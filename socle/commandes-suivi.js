/* ODICOLOR 2.0 — Suivi partagé vendeur ↔ magasin des commandes (SIMULÉ en mémoire : aucun serveur, aucun réseau,
   aucune donnée réelle, rien écrit dans Airtable, rien envoyé).
   Le serveur déduit rôle et périmètre de la SESSION, jamais de la requête.
   - vendeur : crée et révise ses brouillons, DÉCLARE la transmission (déclaré ≠ reçu) ;
   - magasin : confirme la réception, prépare, déclare prête, livre (preuve de remise obligatoire) ;
   - ebp (rapprochement système) : seul à pouvoir marquer « Facturée dans EBP », avec une pièce EBP concordante, une seule fois ;
   - direction : lecture seule.
   Chaque opération porte un identifiant unique (rejeu = premier résultat) et la révision lue (écart = conflit :
   rien n'est écrasé, la version serveur est renvoyée pour reprise humaine). Historique des changements en ajout seul.
   Un prix manquant reste « À confirmer » ; aucun ancien tarif n'est repris. */
(function (racine) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const C = node ? require('../commandes-magasin.js') : racine.ODICOLOR_COMMANDES;
  const copie = o => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const S = C.STATES; // À envoyer, Transmise, Confirmée par Mohamed, En préparation, Prête, Livrée, Facturée dans EBP
  const ROLES = ['vendeur', 'magasin', 'ebp', 'direction'];
  // Transition (index d'arrivée) → rôle autorisé et type de preuve exigé par commandes-magasin.avancer.
  const QUI = { 1: 'vendeur', 2: 'magasin', 3: 'magasin', 4: 'magasin', 5: 'magasin', 6: 'ebp' };
  const PREUVE = { 1: 'declaration-envoi', 2: 'confirmation-mohamed', 3: 'statut-mohamed', 4: 'statut-mohamed', 5: 'preuve-livraison', 6: 'facture-ebp' };
  const MODIFIABLE = ['Brouillon', 'À envoyer'];
  const INTROUVABLE = 'Commande introuvable ou accès refusé.'; // même message : pas de fuite d'existence

  class Serveur {
    constructor({ horloge = () => new Date().toISOString() } = {}) {
      this.horloge = horloge; this.sessions = new Map(); this.commandes = new Map(); this.recus = new Map();
      this.audit = []; this.pieces = new Map(); this.piecesUtilisees = new Map();
    }
    // Persistance : l'état complet se sérialise tel quel (les sessions n'en font PAS partie : elles viennent de la configuration).
    exporter() {
      return { v: 1, commandes: [...this.commandes.values()].map(copie), recus: [...this.recus.entries()].map(([k, x]) => [k, copie(x)]),
        audit: this.audit.map(copie), pieces: [...this.pieces.values()].map(copie), piecesUtilisees: [...this.piecesUtilisees.entries()] };
    }
    importer(etat) {
      if (!etat || etat.v !== 1 || !Array.isArray(etat.commandes)) throw new Error('État illisible.');
      this.commandes = new Map(etat.commandes.map(c => [c.id, copie(c)])); this.recus = new Map(etat.recus.map(([k, x]) => [k, copie(x)]));
      this.audit = etat.audit.map(e => Object.freeze(copie(e))); this.pieces = new Map(etat.pieces.map(x => [x.reference, Object.freeze(copie(x))]));
      this.piecesUtilisees = new Map(etat.piecesUtilisees);
    }
    _tracer(e) { this.audit.push(Object.freeze(Object.assign({ n: this.audit.length + 1, le: this.horloge() }, e))); }

    // Session fictive : le jeton n'est connu que de son appareil ; rôle et périmètre viennent d'ici.
    ouvrirSession(jeton, { utilisateur, role, magasinId = null }) {
      if (!ROLES.includes(role)) throw new Error('Rôle inconnu.');
      if (typeof jeton !== 'string' || jeton.length < 8 || this.sessions.has(jeton)) throw new Error('Jeton invalide.');
      if (['vendeur', 'magasin'].includes(role) && !magasinId) throw new Error('Périmètre magasin obligatoire.');
      this.sessions.set(jeton, { utilisateur, role, magasinId, actif: true }); this._tracer({ type: 'session', acteur: utilisateur, role, statut: 'ouverte' });
    }
    revoquer(jeton) { const s = this.sessions.get(jeton); if (s) { s.actif = false; this._tracer({ type: 'session', acteur: s.utilisateur, role: s.role, statut: 'revoquee' }); } }
    // Pièces EBP importées (lecture seule, jamais modifiées) : seule source d'une facturation.
    importerPieceEbp(piece) {
      if (!piece || typeof piece.reference !== 'string' || !piece.reference || !Number.isSafeInteger(piece.htCents) || piece.htCents < 0 || typeof piece.clientId !== 'string') throw new Error('Pièce EBP invalide.');
      if (this.pieces.has(piece.reference)) throw new Error('Pièce déjà importée.');
      this.pieces.set(piece.reference, Object.freeze(copie(piece)));
    }

    _visible(s, c) {
      if (s.role === 'direction') return true;
      if (c.magasinId !== s.magasinId) return false;
      if (s.role === 'vendeur') return c.vendeur === s.utilisateur;
      if (s.role === 'magasin') return !['Brouillon', S[0]].includes(c.statut); // le magasin ne voit que ce qui a été déclaré transmis
      return false;
    }
    _entrer(jeton, op) {
      const s = this.sessions.get(jeton);
      const refus = motif => { const r = { statut: 'refuse', motif }; this._tracer({ type: 'refus', opId: op && op.opId, acteur: s ? s.utilisateur : 'inconnu', role: s ? s.role : null, id: op && op.id, motif }); if (op && typeof op.opId === 'string' && s && s.actif) this.recus.set(jeton + '|' + op.opId, { empreinte: JSON.stringify(op), r }); return r; };
      if (!s || !s.actif) return { refus: refus('Session inconnue ou révoquée.') };
      if (!op || typeof op.opId !== 'string' || op.opId.length < 8) return { refus: refus('Opération illisible : identifiant unique manquant.') };
      const cle = jeton + '|' + op.opId, empreinte = JSON.stringify(op), deja = this.recus.get(cle);
      if (deja) return { refus: deja.empreinte === empreinte ? Object.assign({}, deja.r, { dejaRecu: true }) : { statut: 'refuse', motif: 'Identifiant d’opération déjà utilisé avec un autre contenu.' } };
      return { s, cle, empreinte, refus };
    }
    _clore(cle, empreinte, r) { this.recus.set(cle, { empreinte, r }); return r; }
    _ecrire(c, s, op, evenement) {
      c.revision += 1; c.dernierActeur = s.utilisateur;
      c.journal.push({ revision: c.revision, le: this.horloge(), acteur: s.utilisateur, role: s.role, opId: op.opId, evenement });
      this._tracer({ type: 'ecriture', opId: op.opId, acteur: s.utilisateur, role: s.role, id: c.id, revision: c.revision, evenement, statut: 'applique' });
    }
    _vue(c) { return copie(c); }

    // op = { opId, commande: {…saisie de commandes-magasin.construire…}, uuid, brouillon }
    creer(jeton, op) {
      const e = this._entrer(jeton, op); if (!e.s) return e.refus; const { s, cle, empreinte, refus } = e;
      if (s.role !== 'vendeur') return refus('Seul un vendeur crée une commande.');
      try {
        const base = C.construire(op.commande, { uuid: op.uuid, date: this.horloge(), brouillon: op.brouillon === true });
        const existante = this.commandes.get(base.id);
        if (existante) { // restauration / seconde soumission : jamais de doublon, jamais d'écrasement
          if (!this._visible(s, existante)) return refus(INTROUVABLE);
          return this._clore(cle, empreinte, { statut: 'existe', commande: this._vue(existante) });
        }
        const c = Object.assign({}, base, { vendeur: s.utilisateur, magasinId: s.magasinId, revision: 0, journal: [] });
        this.commandes.set(c.id, c); this._ecrire(c, s, op, 'creation');
        return this._clore(cle, empreinte, { statut: 'applique', commande: this._vue(c) });
      } catch (err) { return refus(err.message); }
    }
    // Révision d'un brouillon ou d'une commande « À envoyer » : le prix manquant reste à confirmer tant qu'il n'est pas saisi.
    modifier(jeton, op) {
      const e = this._entrer(jeton, op); if (!e.s) return e.refus; const { s, cle, empreinte, refus } = e;
      const c = this.commandes.get(op.id);
      if (!c || !this._visible(s, c)) return refus(INTROUVABLE);
      if (s.role !== 'vendeur') return refus('Seul le vendeur auteur révise sa commande.');
      if (!MODIFIABLE.includes(c.statut)) return refus('Commande déjà transmise : non modifiable.');
      if (op.revisionLue !== c.revision) return this._clore(cle, empreinte, { statut: 'conflit', motif: 'La commande a changé ailleurs.', serveur: this._vue(c) });
      try {
        const brouillon = op.brouillon === true;
        const neuve = C.construire(op.commande, { uuid: c.id, date: c.creeLe, remiseMax: c.remiseMax, brouillon });
        const maj = Object.assign({}, c, neuve, { historique: c.historique, statut: brouillon ? 'Brouillon' : S[0], vendeur: c.vendeur, magasinId: c.magasinId, revision: c.revision, journal: c.journal });
        if (!brouillon && maj.lignes.some(l => l.pu === null)) return refus('Prix à confirmer : la commande ne peut pas partir sans prix.');
        this.commandes.set(c.id, maj); this._ecrire(maj, s, op, brouillon ? 'revision-brouillon' : 'completee');
        return this._clore(cle, empreinte, { statut: 'applique', commande: this._vue(maj) });
      } catch (err) { return refus(err.message); }
    }
    // op = { opId, id, revisionLue, vers, preuve:{reference} }
    avancer(jeton, op) {
      const e = this._entrer(jeton, op); if (!e.s) return e.refus; const { s, cle, empreinte, refus } = e;
      const c = this.commandes.get(op.id);
      if (!c || !this._visible(s, c)) return refus(INTROUVABLE);
      const idx = S.indexOf(op.vers);
      if (idx < 1) return refus('Transition inconnue.');
      if (idx === 6) return refus('« Facturée dans EBP » ne se déclare pas : elle résulte d’un rapprochement avec une pièce EBP.');
      if (QUI[idx] !== s.role) return refus('Ce rôle ne peut pas poser cet état.');
      if (op.revisionLue !== c.revision) return this._clore(cle, empreinte, { statut: 'conflit', motif: 'La commande a changé ailleurs.', serveur: this._vue(c) });
      if (c.statut === 'Brouillon' || S.indexOf(c.statut) !== idx - 1) return refus('Vérifie l’état précédent : saut ou retour refusé.');
      if (idx === 5 && !(op.preuve && typeof op.preuve.reference === 'string' && op.preuve.reference.trim())) return refus('Livraison sans preuve de remise refusée.');
      try {
        const reference = idx === 1 ? 'Transmission déclarée par le vendeur (réception non confirmée)' : op.preuve && op.preuve.reference || ('Statut posé par ' + s.utilisateur);
        const nouv = C.avancer(c, op.vers, { type: PREUVE[idx], reference }, this.horloge());
        const maj = Object.assign({}, nouv); this.commandes.set(c.id, maj); this._ecrire(maj, s, op, 'etat:' + op.vers);
        return this._clore(cle, empreinte, { statut: 'applique', commande: this._vue(maj) });
      } catch (err) { return refus(err.message); }
    }
    // Rapprochement EBP : seul chemin vers « Facturée dans EBP ». Une pièce ne sert qu'une fois.
    rapprocherEbp(jeton, op) {
      const e = this._entrer(jeton, op); if (!e.s) return e.refus; const { s, cle, empreinte, refus } = e;
      if (s.role !== 'ebp') return refus('Le rapprochement EBP est réservé au service de rapprochement.');
      const c = this.commandes.get(op.id), p = this.pieces.get(op.reference);
      if (!c) return refus(INTROUVABLE);
      if (!p) return refus('Aucune pièce EBP importée avec cette référence : pas de facturation sans preuve.');
      if (c.statut !== S[5]) return refus('Seule une commande livrée peut être rapprochée.');
      if (op.revisionLue !== c.revision) return this._clore(cle, empreinte, { statut: 'conflit', motif: 'La commande a changé ailleurs.', serveur: this._vue(c) });
      if (this.piecesUtilisees.has(p.reference)) return refus('Pièce EBP déjà rapprochée d’une autre commande.');
      if (c.total === null) return refus('Prix à confirmer : rapprochement impossible.');
      if (p.clientId !== c.clientId || p.htCents !== c.total) return refus('La pièce EBP ne concorde pas (client ou total HT).');
      try {
        const maj = C.avancer(c, S[6], { type: 'facture-ebp', reference: p.reference }, this.horloge());
        this.commandes.set(c.id, maj); this.piecesUtilisees.set(p.reference, c.id); this._ecrire(maj, s, op, 'etat:' + S[6]);
        return this._clore(cle, empreinte, { statut: 'applique', commande: this._vue(maj) });
      } catch (err) { return refus(err.message); }
    }
    lire(jeton, id) {
      const s = this.sessions.get(jeton); if (!s || !s.actif) throw new Error('Session inconnue ou révoquée.');
      const c = this.commandes.get(id); if (!c || !this._visible(s, c)) throw new Error(INTROUVABLE);
      return this._vue(c);
    }
    liste(jeton) {
      const s = this.sessions.get(jeton); if (!s || !s.actif) throw new Error('Session inconnue ou révoquée.');
      return [...this.commandes.values()].filter(c => this._visible(s, c)).map(c => this._vue(c));
    }
  }

  const api = { Serveur, ROLES };
  if (node) module.exports = api; else racine.SocleCommandesSuivi = api;
})(typeof self !== 'undefined' ? self : this);
