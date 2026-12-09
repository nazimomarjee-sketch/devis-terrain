'use strict';
// Application Commandes : un lien, deux profils (vendeur / magasin) selon le jeton de l'appareil.
// Aucun innerHTML (données affichées en texte seulement). Hors connexion : file persistante, synchronisation au retour du réseau.
(function () {
  const API = window.ODICOLOR_COMMANDES, SYNC = window.ODICOLOR_COMMANDES_SYNC;
  const CLE_JETON = 'odicolor-cmd-jeton', CLE_FILE = 'odicolor-cmd-file', CLE_MOI = 'odicolor-cmd-moi';
  const mem = {};
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch { return mem[k] == null ? null : mem[k]; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { mem[k] = v; } },
    del(k) { try { localStorage.removeItem(k); } catch { delete mem[k]; } }
  };
  const ETAPES = ['À envoyer', 'Transmise', 'Confirmée par Mohamed', 'En préparation', 'Prête', 'Livrée', 'Facturée dans EBP'];
  const LIBELLE = { 'Brouillon': 'Brouillon', 'À envoyer': 'Prête à envoyer', 'Transmise': 'Envoyée · réception non confirmée', 'Confirmée par Mohamed': 'Reçue par Mohamed ✔', 'En préparation': 'En préparation', 'Prête': 'Prête · disponible', 'Livrée': 'Livrée', 'Facturée dans EBP': 'Facturée (EBP)' };
  const $app = document.getElementById('app'), $etat = document.getElementById('etat'), $profil = document.getElementById('profil');
  const etat = { moi: null, commandes: [], file: [], alertes: [], enLigne: true, onglet: 'nouvelles', formulaire: false };
  let client = null, minuteur = null;

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
    return e;
  }
  const court = c => 'CMD-' + c.id.slice(0, 8);
  const eur = n => API.eur(n);
  const montrer = (...n) => { $app.replaceChildren(...n.flat().filter(x => x != null && x !== false)); };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));
  const attente = id => etat.file.filter(o => o.id === id);
  function pastille() {
    const n = etat.file.length;
    $etat.textContent = (etat.enLigne ? 'En ligne' : 'Hors connexion') + (n ? ' · ' + n + ' en attente' : '');
    $etat.className = 'pastille' + (etat.enLigne ? '' : ' hors');
  }

  // ---------- démarrage, appairage, accès ----------
  function appairage(jeton) {
    ls.set(CLE_JETON, jeton); ls.del(CLE_FILE); ls.del(CLE_MOI); history.replaceState(null, '', location.pathname + location.search);
  }
  function vueAppairer(msg) {
    const champ = h('input', { id: 'jeton', autocomplete: 'off', placeholder: 'M1.…', 'aria-label': 'Code d’appairage', maxlength: 60 });
    montrer(h('div', { class: 'carte' }, h('h1', {}, 'Appairer cet appareil'),
      h('p', {}, 'Ouvre le lien personnel que le responsable t’a transmis, ou colle ici ton code d’appairage.'),
      msg && h('p', { class: 'alerte carte', role: 'alert' }, msg), h('label', { for: 'jeton' }, 'Code d’appairage'), champ,
      h('p', {}, h('button', { onclick: () => { const v = champ.value.trim(); if (!/^[A-Z0-9]{1,8}\.[a-f0-9]{48}$/.test(v)) { vueAppairer('Code invalide.'); return; } appairage(v); demarrer(); } }, 'Appairer'))));
  }
  function vueRevoque() {
    clearInterval(minuteur); $profil.textContent = '';
    montrer(h('div', { class: 'carte alerte', role: 'alert' }, h('h1', {}, 'Accès refusé ou révoqué'),
      h('p', {}, 'Cet appareil n’est plus autorisé. Les commandes déjà envoyées ne sont pas perdues. Demande un nouveau lien au responsable.'),
      h('button', { class: 'sec', onclick: () => { ls.del(CLE_JETON); ls.del(CLE_MOI); vueAppairer(); } }, 'Appairer à nouveau')));
  }
  async function demarrer() {
    const m = /^#\/appairer\/([A-Z0-9]{1,8}\.[a-f0-9]{48})$/.exec(location.hash);
    if (m) appairage(m[1]);
    const jeton = ls.get(CLE_JETON);
    if (!jeton) return vueAppairer();
    client = SYNC.client({ jeton, fetchFn: (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(8000) }),
      stockage: { lire: async () => { try { return JSON.parse(ls.get(CLE_FILE) || 'null'); } catch { return null; } }, ecrire: async v => ls.set(CLE_FILE, JSON.stringify(v)) } });
    try { etat.moi = await client.moi(); ls.set(CLE_MOI, JSON.stringify(etat.moi)); etat.enLigne = true; }
    catch (e) {
      if (e.auth) return vueRevoque();
      const c = ls.get(CLE_MOI); if (!c) { montrer(h('p', { class: 'carte avert' }, 'Première connexion impossible hors ligne : reviens avec du réseau.')); return; }
      etat.moi = JSON.parse(c); etat.enLigne = false;
    }
    $profil.textContent = etat.moi.utilisateur + ' · ' + (etat.moi.role === 'magasin' ? 'Magasin' : etat.moi.role === 'vendeur' ? 'Vendeur' : etat.moi.role);
    await cycle(true);
    clearInterval(minuteur); minuteur = setInterval(() => { if (!document.hidden) cycle(); }, 10000);
  }
  async function cycle() {
    if (!client) return;
    try {
      const b = await client.synchroniser();
      if (b.auth) return vueRevoque();
      if (b.interrompu) etat.enLigne = false; else { await client.rafraichir(); etat.enLigne = true; }
    } catch (e) { if (e.auth) return vueRevoque(); etat.enLigne = false; }
    const av = await client.avancement();
    Object.assign(etat, { commandes: av.commandes || [], file: av.file, alertes: av.alertes });
    pastille();
    if (!etat.formulaire) rendre();
  }
  function rendre() { if (!etat.moi) return; if (etat.moi.role === 'vendeur') vueVendeur(); else if (etat.moi.role === 'magasin') vueMagasin(); else montrer(h('p', { class: 'carte' }, 'Profil en lecture : ' + etat.moi.role)); }
  const envoyer = async (action, payload) => { await client.empiler(action, payload); await cycle(); };
  function bandeauAlertes() {
    return etat.alertes.map(a => h('div', { class: 'carte alerte', role: 'alert' }, h('strong', {}, a.statut === 'conflit' ? 'Conflit : la commande a changé ailleurs' : 'Opération refusée'),
      h('p', {}, a.motif || ''), a.serveur && h('p', { class: 'mut' }, 'Version actuelle : ' + a.serveur.client + ' · ' + LIBELLE[a.serveur.statut]),
      h('button', { class: 'sec', onclick: async () => { await client.fermerAlerte(a.opId); await cycle(); } }, 'J’ai compris')));
  }
  const etapes = c => { const i = ETAPES.indexOf(c.statut); return h('ul', { class: 'etapes', 'aria-label': 'Avancement : ' + LIBELLE[c.statut] }, ETAPES.map((_, k) => h('li', { class: k <= i ? 'fait' : '' }))); };
  const lignesTexte = c => c.lignes.map(l => h('li', {}, l.ref + ' · ' + l.designation + ' × ' + (l.q / 1000) + ' · ' + (l.pu === null ? 'Prix à confirmer' : eur(l.pu) + ' HT')));
  const badges = c => h('span', {}, c.urgence === 'urgente' && h('span', { class: 'badge urgent' }, 'URGENT'), ' ', attente(c.id).length ? h('span', { class: 'badge attente' }, '⏳ en attente d’envoi') : null);
  const avertIndispo = c => c.indisponibles && c.indisponibles.length ? h('div', { class: 'carte avert', role: 'alert' }, h('strong', {}, 'Produit(s) indisponible(s) signalé(s) par Mohamed'), h('ul', {}, c.indisponibles.map(x => h('li', {}, x.ref + ' : ' + x.motif)))) : null;

  // ---------- profil VENDEUR ----------
  function vueVendeur() {
    const liste = [...etat.commandes].sort((a, b) => String(b.creeLe).localeCompare(String(a.creeLe)));
    const enAttenteCreation = etat.file.filter(o => o.action === 'creer');
    montrer(h('div', { class: 'rang' }, h('button', { onclick: () => formulaire() }, '＋ Nouvelle commande'), h('button', { class: 'sec', onclick: () => cycle() }, 'Actualiser')),
      ...bandeauAlertes(),
      enAttenteCreation.length ? h('div', { class: 'carte avert' }, h('strong', {}, '⏳ ' + enAttenteCreation.length + ' commande(s) enregistrée(s) sur ce téléphone, envoi dès le retour du réseau'), h('ul', {}, enAttenteCreation.map(o => h('li', {}, o.client || 'Commande')))) : null,
      !liste.length && !enAttenteCreation.length ? h('p', { class: 'mut' }, 'Aucune commande pour l’instant.') : null,
      h('div', { class: 'grille' }, liste.map(carteVendeur)));
  }
  function carteVendeur(c) {
    const modifiable = ['Brouillon', 'À envoyer'].includes(c.statut), nonChiffre = c.lignes.some(l => l.pu === null) && !modifiable && c.statut !== 'Facturée dans EBP';
    return h('article', { class: 'carte' + (c.urgence === 'urgente' ? ' urgente' : '') },
      h('div', { class: 'rang' }, h('strong', {}, c.client), badges(c)), h('div', { class: 'mut' }, court(c) + ' · ' + (c.mode === 'livraison' ? 'Livraison' : 'Retrait')),
      etapes(c), h('p', {}, h('strong', {}, LIBELLE[c.statut])), c.statut === 'Transmise' && h('p', { class: 'mut' }, 'En attente de la confirmation de réception par Mohamed.'),
      h('p', {}, c.total === null ? 'Prix à confirmer' : 'Total ' + eur(c.total) + ' HT'), h('ul', {}, lignesTexte(c)), c.note && h('p', { class: 'mut' }, 'Commentaire : ' + c.note), avertIndispo(c),
      h('p', { class: 'mut' }, 'EBP reste la référence des devis et factures.'),
      modifiable && h('button', { onclick: () => formulaire(c) }, 'Compléter / envoyer à Mohamed'),
      nonChiffre && h('button', { class: 'sec', onclick: () => formulairePrix(c) }, 'Saisir les prix à confirmer'));
  }
  function formulairePrix(c) {
    etat.formulaire = true; const champs = c.lignes.filter(l => l.pu === null).map(l => ({ l, i: h('input', { inputmode: 'decimal', 'aria-label': 'Prix HT ' + l.ref, placeholder: 'Prix HT' }) }));
    const msg = h('p', { role: 'alert', class: 'mut' });
    montrer(h('div', { class: 'carte' }, h('h1', {}, 'Prix à confirmer · ' + c.client), ...champs.map(x => h('div', {}, h('label', {}, x.l.ref + ' · ' + x.l.designation), x.i)), msg,
      h('div', { class: 'rang' }, h('button', { onclick: async () => {
        const prix = champs.filter(x => x.i.value.trim()).map(x => ({ ref: x.l.ref, pu: x.i.value.trim() }));
        if (!prix.length) { msg.textContent = 'Saisis au moins un prix.'; return; }
        etat.formulaire = false; await envoyer('chiffrer', { id: c.id, revisionLue: c.revision, prix }); rendre();
      } }, 'Enregistrer les prix'), h('button', { class: 'sec', onclick: () => { etat.formulaire = false; rendre(); } }, 'Annuler'))));
  }
  function formulaire(c) {
    etat.formulaire = true;
    const p = new URLSearchParams((location.hash.split('?')[1]) || '');
    const clientId = c ? c.clientId : (/^rec[A-Za-z0-9]{14}$/.test(p.get('clientId') || '') ? p.get('clientId') : null);
    const nomInit = c ? c.client : (p.get('client') || '').slice(0, 150);
    const nom = h('input', { id: 'f-client', value: nomInit, maxlength: 150, readonly: !!(c || clientId), placeholder: 'Nom du garage' });
    const mode = h('select', { id: 'f-mode' }, h('option', { value: 'retrait' }, 'Retrait au dépôt'), h('option', { value: 'livraison' }, 'Livraison'));
    const adresse = h('input', { id: 'f-adresse', maxlength: 180, value: c ? c.adresseLivraison : '', placeholder: 'Adresse de livraison' });
    const date = h('input', { id: 'f-date', type: 'date', value: c ? c.dateLivraison : '' });
    const urgence = h('input', { id: 'f-urgence', type: 'checkbox' }); if (c && c.urgence === 'urgente') urgence.checked = true;
    const regl = h('input', { id: 'f-regl', type: 'checkbox' }); if (c && c.paiementVerifie) regl.checked = true;
    const note = h('textarea', { id: 'f-note', maxlength: 300, rows: 2 }, c ? c.note : '');
    const zone = h('div', { id: 'lignes' }), msg = h('p', { role: 'alert', class: 'alerte' });
    if (c) mode.value = c.mode;
    const ajouterLigne = l => {
      const r = { ref: h('input', { 'aria-label': 'Référence produit', placeholder: 'Référence', maxlength: 60, value: l ? l.ref : '' }), des: h('input', { 'aria-label': 'Désignation', placeholder: 'Désignation', maxlength: 120, value: l ? l.designation : '' }),
        q: h('input', { 'aria-label': 'Quantité', inputmode: 'decimal', placeholder: 'Qté', value: l ? String(l.q / 1000) : '1' }), pu: h('input', { 'aria-label': 'Prix HT unitaire', inputmode: 'decimal', placeholder: 'Prix HT (vide = à confirmer)', value: l && l.pu !== null ? String(l.pu / 100) : '' }),
        rem: h('input', { 'aria-label': 'Remise %', inputmode: 'decimal', placeholder: 'Remise %', value: l && l.remise ? String(l.remise / 100) : '' }) };
      const bloc = h('div', { class: 'ligne' }, r.ref, r.des, r.q, r.pu, r.rem, h('button', { class: 'sec', 'aria-label': 'Retirer la ligne', onclick: () => { if (zone.children.length > 1) { zone.removeChild(bloc); lignes.splice(lignes.indexOf(r), 1); } } }, 'Retirer'));
      lignes.push(r); zone.append(bloc);
    };
    const lignes = []; if (c) c.lignes.forEach(ajouterLigne); else ajouterLigne();
    const lire = () => ({ clientId: clientId || ('local:' + (1 + (Number.parseInt(ls.get('odicolor-cmd-local') || '0', 10) || 0))), client: nom.value.trim(), paiementVerifie: regl.checked, mode: mode.value,
      adresseLivraison: mode.value === 'livraison' ? adresse.value.trim() : '', dateLivraison: mode.value === 'livraison' ? date.value : '', note: note.value.trim(),
      lignes: lignes.map(r => ({ ref: r.ref.value.trim(), designation: r.des.value.trim() || r.ref.value.trim(), q: r.q.value.trim() || '1', pu: r.pu.value.trim(), remise: r.rem.value.trim() })) });
    const valider = brouillon => {
      const s = lire(); const sansPrix = s.lignes.some(l => l.pu === '');
      try { API.construire(s, { uuid: c ? c.id.toLowerCase() : uuid(), date: new Date().toISOString(), brouillon: brouillon || sansPrix }); } catch (e) { msg.textContent = e.message; return null; }
      if (!brouillon && !regl.checked) { msg.textContent = 'Vérifie les conditions de règlement du client avant l’envoi.'; return null; }
      msg.textContent = ''; return s;
    };
    const valideEnvoi = async (brouillon) => {
      const s = valider(brouillon); if (!s) return;
      if (!clientId && !c) ls.set('odicolor-cmd-local', String(Number.parseInt(s.clientId.slice(6), 10)));
      const extra = { urgence: urgence.checked ? 'urgente' : 'normale', transmettre: !brouillon };
      etat.formulaire = false;
      if (c) await envoyer('modifier', { id: c.id, revisionLue: c.revision, commande: s, brouillon, ...extra });
      else await envoyer('creer', { uuid: uuid(), commande: s, brouillon, ...extra });
      history.replaceState(null, '', location.pathname); rendre();
    };
    montrer(h('div', { class: 'carte' }, h('h1', {}, c ? 'Compléter la commande' : 'Nouvelle commande'),
      !clientId && !c ? h('p', { class: 'mut' }, 'Client saisi à la main : rattache-le ensuite à sa fiche. Depuis une fiche client, utilise le lien « Commande » pour le sélectionner.') : null,
      h('label', { for: 'f-client' }, 'Garage'), nom, h('label', { for: 'f-mode' }, 'Remise'), mode,
      h('div', { class: mode.value === 'livraison' ? '' : '' }, h('label', { for: 'f-adresse' }, 'Adresse (livraison)'), adresse, h('label', { for: 'f-date' }, 'Date demandée (livraison)'), date),
      h('h2', {}, 'Produits'), zone, h('button', { class: 'sec', onclick: () => ajouterLigne() }, '＋ Ajouter un produit'),
      h('label', { for: 'f-note' }, 'Commentaire pour Mohamed'), note,
      h('label', {}, urgence, ' Commande urgente'), h('label', {}, regl, ' Conditions de règlement vérifiées'),
      msg, h('div', { class: 'rang' }, h('button', { class: 'ok', onclick: () => valideEnvoi(false) }, 'Envoyer à Mohamed'), h('button', { class: 'sec', onclick: () => valideEnvoi(true) }, 'Enregistrer en brouillon'),
        h('button', { class: 'sec', onclick: () => { etat.formulaire = false; rendre(); } }, 'Annuler'))));
  }

  // ---------- profil MAGASIN ----------
  const SUIVANT = { 'Transmise': ['Confirmée par Mohamed', 'Confirmer la réception'], 'Confirmée par Mohamed': ['En préparation', 'Préparation en cours'], 'En préparation': ['Prête', 'Commande prête'], 'Prête': ['Livrée', 'Livrer (preuve de remise)'] };
  const ONGLETS = [['nouvelles', 'Nouvelles', ['Transmise']], ['encours', 'En cours', ['Confirmée par Mohamed', 'En préparation', 'Prête']], ['histo', 'Historique', ['Livrée', 'Facturée dans EBP']]];
  function vueMagasin() {
    const def = ONGLETS.find(o => o[0] === etat.onglet) || ONGLETS[0];
    const nb = o => etat.commandes.filter(c => o[2].includes(c.statut)).length;
    const liste = etat.commandes.filter(c => def[2].includes(c.statut)).sort((a, b) => (b.urgence === 'urgente') - (a.urgence === 'urgente') || String(a.creeLe).localeCompare(String(b.creeLe)));
    montrer(h('div', { class: 'onglets' }, ONGLETS.map(o => h('button', { 'aria-pressed': String(o[0] === def[0]), onclick: () => { etat.onglet = o[0]; vueMagasin(); } }, o[1] + ' (' + nb(o) + ')')),
      h('button', { class: 'sec', onclick: () => cycle() }, 'Actualiser')), ...bandeauAlertes(),
      !liste.length ? h('p', { class: 'mut' }, 'Aucune commande dans cet onglet.') : null, h('div', { class: 'grille' }, liste.map(carteMagasin)));
  }
  function carteMagasin(c) {
    const suivant = SUIVANT[c.statut];
    return h('article', { class: 'carte' + (c.urgence === 'urgente' ? ' urgente' : '') },
      h('div', { class: 'rang' }, h('strong', {}, c.client), badges(c)), h('div', { class: 'mut' }, court(c) + ' · ' + (c.mode === 'livraison' ? 'Livraison ' + (c.dateLivraison || '') + ' · ' + c.adresseLivraison : 'Retrait au dépôt')),
      etapes(c), h('p', {}, h('strong', {}, LIBELLE[c.statut])), h('ul', {}, lignesTexte(c)), c.note && h('p', {}, 'Commentaire : ' + c.note), avertIndispo(c),
      suivant && h('div', { class: 'rang' }, h('button', { class: 'ok', onclick: () => suivant[0] === 'Livrée' ? formulaireLivraison(c) : envoyer('avancer', { id: c.id, revisionLue: c.revision, vers: suivant[0] }) }, suivant[1]),
        ['Transmise', 'Confirmée par Mohamed', 'En préparation', 'Prête'].includes(c.statut) && h('button', { class: 'sec', onclick: () => formulaireIndispo(c) }, 'Signaler un produit indisponible')));
  }
  function formulaireLivraison(c) {
    etat.formulaire = true; const preuve = h('input', { id: 'preuve', maxlength: 160, placeholder: 'Nom de la personne et n° de bon' }), msg = h('p', { role: 'alert', class: 'alerte' });
    montrer(h('div', { class: 'carte' }, h('h1', {}, 'Livraison · ' + c.client), h('p', {}, court(c)), h('label', { for: 'preuve' }, 'Preuve de remise (obligatoire)'), preuve, msg,
      h('div', { class: 'rang' }, h('button', { class: 'ok', onclick: async () => { const v = preuve.value.trim(); if (v.length < 3) { msg.textContent = 'Indique qui a reçu la commande ou le numéro de bon.'; return; } etat.formulaire = false; await envoyer('avancer', { id: c.id, revisionLue: c.revision, vers: 'Livrée', preuve: { reference: v } }); rendre(); } }, 'Confirmer la livraison'),
        h('button', { class: 'sec', onclick: () => { etat.formulaire = false; rendre(); } }, 'Annuler'))));
  }
  function formulaireIndispo(c) {
    etat.formulaire = true; const deja = new Map((c.indisponibles || []).map(x => [x.ref, x.motif]));
    const rangs = c.lignes.map(l => { const cb = h('input', { type: 'checkbox', 'aria-label': 'Indisponible ' + l.ref }); cb.checked = deja.has(l.ref); const mo = h('input', { maxlength: 200, 'aria-label': 'Motif ' + l.ref, placeholder: 'Motif (rupture, retour prévu…)', value: deja.get(l.ref) || '' }); return { l, cb, mo }; });
    montrer(h('div', { class: 'carte' }, h('h1', {}, 'Produits indisponibles · ' + c.client), ...rangs.map(r => h('div', { class: 'ligne' }, h('label', {}, r.cb, ' ' + r.l.ref + ' · ' + r.l.designation), r.mo)),
      h('div', { class: 'rang' }, h('button', { onclick: async () => { etat.formulaire = false; await envoyer('signaler', { id: c.id, revisionLue: c.revision, indisponibles: rangs.filter(r => r.cb.checked).map(r => ({ ref: r.l.ref, motif: r.mo.value.trim() || 'Indisponible' })) }); rendre(); } }, 'Enregistrer le signalement'),
        h('button', { class: 'sec', onclick: () => { etat.formulaire = false; rendre(); } }, 'Annuler'))));
  }

  // ---------- événements ----------
  window.addEventListener('online', () => cycle());
  window.addEventListener('offline', () => { etat.enLigne = false; pastille(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cycle(); });
  window.addEventListener('hashchange', () => { if (/^#\/nouvelle/.test(location.hash) && etat.moi && etat.moi.role === 'vendeur') formulaire(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  demarrer().then(() => { if (/^#\/nouvelle/.test(location.hash) && etat.moi && etat.moi.role === 'vendeur') formulaire(); });
})();
