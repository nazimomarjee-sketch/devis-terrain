# Suivi partagé des commandes — architecture, Airtable, recette réelle

État au 09/12/2026. Branche isolée `claude/suivi-commandes-magasin-odicolor-v2`. **Rien déployé, rien écrit dans Airtable, aucune donnée réelle.**

## Ce qui existe (Testé en simulation, pas Opérationnel)
| Brique | Fichier | Rôle |
|---|---|---|
| Règles métier | `commandes-magasin.js`, `socle/commandes-suivi.js` | états, rôles, révisions, rapprochement EBP, historique |
| API | `workers/commandes-suivi.mjs` | jeton → rôle/périmètre (hash SHA-256, aucun secret dans le dépôt), limites de taille, écriture persistante avant toute réponse positive |
| Client | `commandes-sync.js` | file persistante, même `opId` à chaque renvoi, conflits/refus gardés en alerte |
| Tests | `tests/commandes-suivi.test.cjs`, `tests/commandes-sync.test.cjs` | coupure avant envoi, réponse perdue, doublons, conflits, restauration, panne de stockage, accès refusés |

## Ce qui n'existe PAS encore
1. **Interface Terrain** : l'écran actuel (`app.js`, historique local IndexedDB + WhatsApp) n'appelle pas `commandes-sync.js`. L'intégration doit conserver le numéro unique, l'accès depuis l'accueil/fiche client et le brouillon sans prix.
2. **Écran magasin** pour Mohamed (confirmer réception, préparation, disponibilité, livraison) : à créer, mobile + poste.
3. **Stockage persistant réel** : l'API attend `stockage.lire/ecrire` mono-écrivain. Choix recommandé : un Durable Object Cloudflare (SQLite) par magasin — hébergement **déjà utilisé** (`wrangler.jsonc`) mais **création de ressource = décision à valider** (coût, données).
4. **Authentification réelle** : le code vérifie des jetons hachés fournis par la configuration privée. La **création des jetons** (un par appareil : Samsung vendeur, poste magasin, rapprochement), leur stockage en secrets Cloudflare et leur révocation sont à faire par le propriétaire ; je ne les génère pas et ne les mets pas dans le dépôt.
5. **Branchement** de la route `/api/commandes/*` dans `workers/odicolor.mjs` : non fait volontairement (production).

## Airtable (étude, lecture seule — aucune écriture faite)
- La base `appcCJdGcilTqKZYE` n'a **pas de table Commandes** (tables : Comptes, Actions, Opportunités, Contacts, Tournées, Imports EBP, Visites & Audits, Devis historiques, Waze).
- Proposition, **à valider avant création** : table `Commandes magasin` en ajout seul — numéro CMD-uuid (clé), Compte lié (lien vers Comptes), statut, total HT (vide si « À confirmer »), dates par état, référence de preuve. Aucun champ existant modifié. Airtable = miroir lisible ; la source de vérité du suivi = stockage serveur ; **EBP = référence des devis et factures** (jamais « Facturée » sans pièce EBP concordante).
- Pas d'écriture automatique tant que vous n'avez pas validé le schéma.

## Recette réelle (à faire par l'utilisateur, après validation des points 1-5)
Samsung : créer → transmettre en < 3 touchers → couper le Wi-Fi/4G au milieu → rétablir : une seule commande, avancement visible sans action. Poste magasin : confirmer, préparer, prête, livrée avec preuve. Conflit volontaire sur deux appareils. Restauration d'une sauvegarde chiffrée sans doublon. Mesurer touchers et temps. Retour arrière : ancienne version PWA conservée, route API débranchée.
Aucune fonctionnalité n'est « Opérationnel » avant ces essais.

## Mise à jour 09/12/2026 (poursuite autonome validée)
Ajoutés : Durable Object SQLite (`workers/commandes-do.mjs`), Worker d'entrée séparé (`workers/commandes-app.mjs`, `wrangler.commandes.jsonc`), application vendeur/magasin (`commandes-app/`), lien depuis la fiche client du Terrain (Réglages › lien Commandes), administration (`scripts/commandes-admin.cjs`), CI. Voir `commandes-deploiement.md`, `commandes-guide-court.md`, `airtable-commandes-magasin.md`. Le point 3 « stockage » ci-dessus est désormais PRÉPARÉ (non déployé) ; les points 1, 2 et 4 sont réalisés en code et testés en émulation, pas sur appareil réel.
