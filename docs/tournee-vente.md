# ODICOLOR Terrain – Tournée vente (candidat, non déployé)

Dans **Tournée → Tournée vente : carte et ordre**, choisir un jour puis ajouter les fiches locales par nom. Le plan du jour déjà présent dans CHARLIE peut servir de point de départ. Le candidat ne réécrit ni ce plan ni le calendrier Laurent, et ne crée pas de deuxième application.

1. **Affiner le départ, le retour et la pause.** Saisir l'heure ; commune ou code postal unique = centre approximatif. Une adresse est résolue uniquement si elle correspond à une fiche locale précisément géolocalisée. Les coordonnées peuvent être saisies. Pas de géocodage externe implicite.
2. **Affiner un arrêt.** Choisir livraison, visite, relance ou prospection. Saisir l'objectif, la durée, le rendez-vous et/ou les heures d'ouverture connues. Un arrêt sans position fiable reste visible ; une adresse non vérifiée ne devient pas un lien Waze vers un centre de commune.
3. **Optimiser, contrôler puis confirmer.** Comparer le temps/kilométrage estimé, revoir les éventuels conflits et choisir l'ordre. Attention : les centres de communes donnent une estimation, pas une position de garage. La confirmation enregistre le plan sur ce téléphone sans envoi.
4. **Sur la route.** Le bouton Waze ouvre la navigation et son trafic. Sur le prochain arrêt, **Arrivé** et **Livré** horodatent deux événements indépendants. Si tu fais les deux, l’arrêt ne compte qu’une fois dans les passages ; Livré seul compte un passage et une livraison. Un second clic ne change pas l’heure. Les détails conservent le compte rendu et la prochaine action.
5. **Bilan.** Circuit prévu, passages, livraisons, absents/reportés et arrêts hors circuit. Le bilan compare l'ordre horodaté des passages prévus avec le circuit initial local. La fiche du bon client montre le pointage sans créer de compte rendu automatiquement. Une livraison ne vaut ni commande, ni facture, ni encaissement.

Protection : identité distincte par numéro de fiche ; même adresse seule = jamais un doublon. Aucune suppression de fiche. Tout le suivi reste dans le stockage local ODICOLOR par jour (60 jours) et ne collecte pas de GPS au pointage. La position n'est demandée qu'au bouton de recalcul. Le calcul est local, sans appel OSRM public. Aucun fond de tuiles externe. Les calculs incluent la pause si le retour franchit son créneau, sinon l’écran indique le motif de non-application. Les dates ont un libellé explicite JJ/MM/AAAA.

## Recette
- `node scripts/build-pwa.cjs --check`
- `node --test tests/*.test.cjs`
- `node --test tests/tournee-carte-browser.cjs` avec Chromium Playwright. Possibilité de spécifier `CHROMIUM` et de sortir des captures fictives avec `CAPS`.

Émulation Samsung, données fictives et réseau intercepté. 625 tests unitaires réussis, deux ignorés ; huit scénarios navigateur réussis. Ni déploiement, ni test Samsung physique. Fond sombre schématique avec repères locaux, pas de fond de rues ; Waze ouvre la vraie carte et choisit la route. Si une carte intégrée redevient nécessaire, utiliser un extrait OpenStreetMap ODbL séparé et le moteur privé déjà préparé (pas de tuiles publiques mises en cache en masse). L’import direct du planning propriétaire ainsi que la recherche vocale et le scan ne sont pas inclus.
