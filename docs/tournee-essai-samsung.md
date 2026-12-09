# Essai Samsung — carte et ordre de la tournée (V51)

Statut : **Développé + Testé en émulation** (Chromium format Samsung). **Pas** Opérationnel tant que tu ne l'as pas essayé toi-même sur ton téléphone.
Branche : `claude/suivi-commandes-magasin-odicolor-v2`. Rien n'est en production, rien n'est fusionné avec CHARLIE.

## Ce que le test vérifie
Carte numérotée · ordre manuel (↑ ↓) · ajouter / retirer · fait / absent / reporté · optimiser (gain km et min) · recalcul depuis ta position · Waze en un clic · retour estimé à Palaiseau · itinéraire routier réel (OSRM public).

## Où l'essayer (aucune dépense, aucun abonnement)
Le Worker de production contient déjà les 4 nouveaux fichiers (vérifié : `tournee-planif.js`, `tournee-routage.js`, `tournee-carte-v51.js/.css`). Il suffit d'un déploiement **séparé du tien**, par exemple un Worker de test `odicolor-tournee-test` (offre gratuite existante) :
1. `node scripts/build-pwa.cjs --check` puis `node scripts/preparer-assets-workers.cjs`.
2. Déploiement depuis ton compte Cloudflare, sous un autre nom que `odicolor-prive`, avec Access limité à ton adresse (voir `docs/CLOUDFLARE_WORKERS.md`, étapes 2 et 3). Aucune variable Airtable nécessaire pour ce test.
3. Le déploiement se fait avec **tes** identifiants Cloudflare : je ne les ai pas et je ne les demande pas dans le chat.
Ton application actuelle n'est pas touchée. Retour arrière : supprimer le Worker de test.

## Parcours à faire sur le Samsung (≈ 10 min)
1. Ouvrir le lien de test, accepter la mise à jour de l'application si elle est proposée.
2. **Ma tournée CHARLIE** → préparer et valider la tournée du jour.
3. Toucher **🗺️ Carte et ordre de la tournée**.
4. Vérifier : points numérotés, tracé routier, « Retour estimé à Palaiseau », bilan km / durée.
5. Monter / descendre un client. Le bilan change-t-il ?
6. **⚡ Optimiser l'ordre** → lire le gain annoncé → Appliquer ou Garder le mien.
7. Marquer un client **Absent**, un autre **Reporté** : ils sortent du calcul, ne disparaissent pas.
8. **📍 Recalculer depuis ma position** (autoriser la localisation).
9. **🧭 Waze** : Waze s'ouvre-t-il sur le bon garage ?
10. Couper le Wi-Fi et les données : la carte et l'ordre fonctionnent-ils (trajets estimés) ?
11. Décocher « Itinéraire routier réel » : plus aucun appel externe.

## À me renvoyer
Les temps de trajet sont-ils crédibles par rapport à ton expérience ? Le nombre de clients de ta journée type ? L'ordre proposé est-il celui que tu aurais choisi ? Tout ce qui est lent, illisible ou trop petit.

## Limites connues (confirmées)
- Itinéraire : service public OSRM, usage raisonnable, **sans trafic temps réel** (Waze le gère à la navigation). Non vérifié avec le vrai service depuis le conteneur de développement (réseau bloqué) : premier essai réel = ton Samsung.
- Pas de fond de carte (rues, noms) : nécessiterait un service de tuiles, non autorisé.
- Visite 30 min, journée 8 h–17 h, pause 45 min : hypothèses réglables, à confirmer.
- Palaiseau = centre de commune, pas une adresse.
- Gain annoncé = comparaison de deux ordres avec la même estimation, pas un kilométrage mesuré.
