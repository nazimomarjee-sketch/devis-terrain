'use strict';
/* Client de synchronisation des commandes (téléphone du vendeur / poste magasin). Non branché sur l'interface, non déployé.
   File d'opérations persistée : une opération garde le MÊME opId à chaque renvoi (le serveur ne l'applique qu'une fois).
   Coupure, réponse perdue ou erreur serveur : l'opération reste en file. Conflit ou refus : retirée de la file et
   gardée dans les alertes avec la version serveur, pour reprise humaine (rien n'est écrasé). */
(function (racine) {
  const nouvelId = () => (racine.crypto || require('node:crypto')).randomUUID();
  const ACTIONS = ['creer', 'modifier', 'avancer', 'rapprocher', 'signaler', 'chiffrer'];
  function client({ base = '', jeton, fetchFn, stockage, genId = nouvelId }) {
    if (typeof jeton !== 'string' || jeton.length < 16 || typeof fetchFn !== 'function') throw Error('Configuration du client incomplète.');
    const charger = async () => (await stockage.lire()) || { file: [], alertes: [], cache: [] };
    const sauver = e => stockage.ecrire(JSON.parse(JSON.stringify(e)));
    const entetes = { authorization: 'Bearer ' + jeton, 'content-type': 'application/json' };
    async function empiler(action, payload) {
      if (!ACTIONS.includes(action)) throw Error('Action inconnue.');
      const e = await charger(), op = { opId: genId(), action, payload };
      e.file.push(op); await sauver(e); return op.opId; // enregistrée localement AVANT tout envoi
    }
    async function synchroniser() {
      const bilan = { envoyees: 0, alertes: 0, interrompu: false, auth: false };
      for (;;) {
        const e = await charger(); if (!e.file.length) break;
        const op = e.file[0]; let rep;
        try {
          rep = await fetchFn(base + '/api/commandes/' + op.action, { method: 'POST', headers: entetes, body: JSON.stringify({ ...op.payload, opId: op.opId }) });
        } catch { bilan.interrompu = true; break; } // réseau coupé ou réponse perdue : on garde l'opération telle quelle
        if (rep.status === 401 || rep.status === 403) { bilan.auth = true; bilan.interrompu = true; break; }
        if (rep.status >= 500 || rep.status === 429) { bilan.interrompu = true; break; }
        let corps = null; try { corps = await rep.json(); } catch { bilan.interrompu = true; break; }
        const r = rep.status === 200 ? corps : { statut: 'refuse', motif: corps && corps.erreur || 'Refusé.' };
        e.file.shift();
        if (r.statut === 'conflit' || r.statut === 'refuse') { e.alertes.push({ opId: op.opId, action: op.action, id: op.payload.id || null, statut: r.statut, motif: r.motif || '', serveur: r.serveur || null, payload: op.payload }); bilan.alertes++; }
        else bilan.envoyees++;
        await sauver(e);
      }
      return bilan;
    }
    async function rafraichir() {
      const rep = await fetchFn(base + '/api/commandes', { method: 'GET', headers: entetes });
      if (rep.status === 401) { const x = Error('Accès refusé ou révoqué.'); x.auth = true; throw x; }
      if (rep.status !== 200) throw Error('Suivi indisponible (' + rep.status + ').');
      const { commandes } = await rep.json(), e = await charger(); e.cache = commandes; await sauver(e); return commandes;
    }
    // Avancement affichable hors connexion : dernier état connu + opérations encore en attente.
    async function avancement() { const e = await charger(); return { commandes: e.cache, enAttente: e.file.length, file: e.file.map(o => ({ opId: o.opId, action: o.action, id: o.payload.id || o.payload.uuid || null, vers: o.payload.vers || null, client: (o.payload.commande && o.payload.commande.client) || null })), alertes: e.alertes }; }
    async function fermerAlerte(opId) { const e = await charger(); e.alertes = e.alertes.filter(x => x.opId !== opId); await sauver(e); }
    async function moi() { const rep = await fetchFn(base + '/api/commandes/moi', { method: 'GET', headers: entetes }); if (rep.status === 401) { const x = Error('Accès refusé ou révoqué.'); x.auth = true; throw x; } if (rep.status !== 200) throw Error('Indisponible.'); return rep.json(); }
    return { empiler, synchroniser, rafraichir, avancement, fermerAlerte, moi };
  }
  const api = { client };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else racine.ODICOLOR_COMMANDES_SYNC = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
