# Application Commandes — déploiement, retour arrière, sauvegarde

**Rien n'est déployé.** Ce document décrit la procédure ; chaque étape marquée ⚠ exige l'accord du propriétaire. Worker séparé de la production (`odicolor-prive` n'est pas touché).

## Coût (offre gratuite uniquement)
Durable Objects SQLite et Workers sont disponibles sur l'offre gratuite ; limites annoncées par Cloudflare : [100 000 requêtes/jour, 100 000 lignes SQL écrites/jour](https://developers.cloudflare.com/durable-objects/platform/pricing) (**à reconfirmer sur cette page le jour du déploiement**). Estimation (hypothèse) : 2 appareils × 1 requête/10 s, écran visible seulement ≈ 17 000 requêtes/jour ; les lectures n'écrivent aucune ligne (testé). Aucun abonnement payant à créer. Si un quota gratuit est dépassé, Cloudflare refuse les opérations (pas de facturation sur l'offre gratuite) : l'appli garde alors les commandes en file sur le téléphone.

## Étapes ⚠ (propriétaire)
1. `node scripts/commandes-admin.cjs creer-secret` → noter le jeton d'administration (hors dépôt, gestionnaire de mots de passe) et enregistrer l'empreinte : `npx wrangler secret put ODICOLOR_ADMIN_HASH -c wrangler.commandes.jsonc`.
2. `npx wrangler deploy -c wrangler.commandes.jsonc` ⚠ (crée le Worker `odicolor-commandes` et la classe `MagasinDO`). Noter l'URL `*.workers.dev`.
3. `export ODICOLOR_COMMANDES_URL=https://…workers.dev ODICOLOR_ADMIN_TOKEN=…` puis :
   - `node scripts/commandes-admin.cjs appareil vendeur nazim "Samsung Nazim"` → ouvrir le lien affiché **une fois** sur le Samsung ;
   - `node scripts/commandes-admin.cjs appareil magasin mohamed "Poste magasin"` → ouvrir le lien sur le poste de Mohamed ;
   - Terrain › Réglages : coller l'URL dans « Lien de l'application Commandes ».
4. Recette réelle (ci-dessous) avec des commandes **fictives** avant toute donnée réelle.

## Retour arrière
- Application : `npx wrangler rollback -c wrangler.commandes.jsonc` ou suppression de l'URL dans Réglages (le bouton disparaît, l'ancienne commande locale + WhatsApp continue de marcher, rien n'est supprimé).
- Production Terrain : non modifiée (ancienne version PWA conservée ; la nouvelle version `fb00f3761385` n'est pas publiée).
- Données : sauvegarde avant toute mise à jour : `node scripts/commandes-admin.cjs sauvegarde sauvegarde-commandes-AAAAMMJJ.json` (fichier confidentiel, hors dépôt, ignoré par git). Restauration (magasin vide uniquement, empreinte vérifiée, jamais d'écrasement) : `… restaurer <fichier>`.
- Appareil perdu : `… appareils` puis `… revoquer <id>` (effet immédiat, tracé).

## Sécurité (ce qui est vérifié par les tests)
Authentification individuelle par appareil (jeton 192 bits, seule l'empreinte stockée), révocation immédiate, rôles contrôlés côté serveur, magasin cloisonné, journal d'audit en ajout seul (déclencheurs SQL), CSP stricte sans script en ligne, aucune requête externe, aucun secret dans le dépôt. **Limite connue** : pas de limitation de débit ; un jeton volé reste valable jusqu'à révocation.
