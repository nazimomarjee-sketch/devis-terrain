# Suivi partagé vendeur ↔ magasin — preuves et recette

Module : `socle/commandes-suivi.js` (simulé en mémoire, aucun réseau, aucun Airtable, aucun envoi, aucune donnée réelle).
Tests : `node --test tests/commandes-suivi.test.cjs` (9 scénarios, deux vendeurs, deux appareils d'un même vendeur, deux sessions magasin, un second magasin, rapprochement EBP, direction).

## Ce qui est vérifié (Testé en simulation — pas Opérationnel)
- Rôle et périmètre déduits de la session, jamais de la requête. Vendeur : crée, révise, **déclare** la transmission. Magasin : confirme, prépare, prête, livre (preuve de remise obligatoire). Direction : lecture seule.
- États distincts : À envoyer → Transmise (déclarée, réception non confirmée) → Confirmée → En préparation → Prête → Livrée → Facturée dans EBP. Pas de saut, pas de retour.
- « Facturée dans EBP » : jamais déclarée ; uniquement par rapprochement avec une pièce EBP importée, concordante (client, total HT), utilisée une seule fois.
- Rejeu d'une opération = premier résultat ; même identifiant avec autre contenu refusé ; restauration d'un numéro existant sans doublon.
- Conflit de révision : rien n'est écrasé, la version serveur est renvoyée pour reprise humaine.
- Accès refusé : même message qu'une commande inexistante (pas de fuite) ; le magasin ne voit que les commandes transmises de son périmètre.
- Prix manquant : « À confirmer », commande non transmissible sans prix ; aucun ancien tarif repris.
- Historique par commande + journal d'audit en ajout seul (refus compris).
- Contrôle d'efficacité : 8 garde-fous sabotés ; 7 détectés. Le 8e (rôle sur `modifier`) est doublé par la règle de visibilité : défense en profondeur, pas un trou.

## Limites connues
- Aucun serveur ni stockage réel : l'adaptateur de production (transaction, authentification) reste à écrire ; créer des tables réelles exige un schéma validé et un export ODICOLOR daté (références, unités, prix HT, paliers, validité).
- L'interface Terrain n'est pas encore branchée sur ce module (la PWA testée reste inchangée, version 5a44703818c9).
- Aucun essai sur Samsung réel.

## Test physique Samsung (accès privé, à faire par l'utilisateur)
1. Ouvrir le lien privé habituel ; relever la version effective et la comparer à `pwa-release.json` (le lien de production servait encore l'ancienne version).
2. Profil de recette et garage fictif uniquement. Depuis l'accueil : carton, quantité 1, prix vide → relever le numéro CMD-….
3. Fermer, rouvrir, retrouver le numéro depuis la fiche client ; le prix reste « À confirmer ».
4. Compléter 3 × 9,99 € HT, remise 10 % → 26,97 € HT.
5. WhatsApp : destinataire fictif seulement ; revenir par Retour Android ; le statut reste « À envoyer ».
6. Sauvegarde chiffrée puis restauration dans un profil vierge : pas de doublon.
7. Mesurer touchers et temps. Noter ce qui échoue ; ne rien déclarer « Opérationnel » avant ce retour.

## Avant tout déploiement
Preuve de restauration + retour arrière (ancienne version PWA conservée). Pas de publication sans accord explicite.
