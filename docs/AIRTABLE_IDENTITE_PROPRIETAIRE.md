# Accès propriétaire ODICOLOR (sans droits Airtable métier dans la connexion)

- Fournisseur : intégration OAuth Airtable publique (sans client secret), seule portée `user.email:read`.
- URL de retour enregistrée : origine HTTPS Terrain exacte suivie de `/auth/airtable/callback`.
- Entrée Samsung et bouton de l’application : `/bureau/connexion`. Cette page vérifie la compatibilité du service worker avant d’ouvrir `/auth/airtable/login`. Le retour ouvre `/#/charlie`.
- L’entrée `/bureau/connexion` est indépendante de l’ancien service worker : s’il est ancien, elle demande de sauvegarder et fermer les fenêtres avant de retenter. Le nouveau worker laisse passer `/auth/` et `/api/` et ne force pas l’activation.
- L’accès Basic reste utilisable pour l’application locale et sa sauvegarde. Il ne rend pas les données Airtable accessibles. L’ancien réglage `ODICOLOR_TERRAIN_PROPRIETAIRE_UNIQUE` ne délègue plus d’autorisation.
- La passerelle utilise son jeton Airtable de lecture distinct, fourni côté serveur. Les jetons renvoyés par le flux d’identité ne sont ni stockés ni utilisés pour lire les dossiers.

Variables de serveur (sans valeurs réelles dans le dépôt) :

- `ODICOLOR_OWNER_OAUTH_CLIENT_ID` : client OAuth public.
- `ODICOLOR_OWNER_OAUTH_ORIGIN` : origine HTTPS canonique, sans slash final.
- `ODICOLOR_OWNER_AIRTABLE_ID` : identifiant Airtable exact du propriétaire, recommandé.
- `ODICOLOR_OWNER_AIRTABLE_EMAIL` : adresse exacte du compte indépendamment vérifiée, utilisable à défaut de l’identifiant. Si les deux valeurs sont présentes, les deux doivent correspondre.
- `ODICOLOR_OWNER_SESSION_KEY` : 32 octets aléatoires indépendants au format hexadécimal (64 caractères), variable scellée, jamais copiée dans une conversation.
- `ODICOLOR_PROXY_RAILWAY=oui` uniquement si l’ingress fiable Railway fournit `X-Forwarded-Proto` et que le service n’accepte pas d’autres accès directs à confiance équivalente.

Les données de la feuille Laurent et du briefing ne sont affichées qu'en mémoire après contrôle de session, sans fusion avec l’optimiseur ou la sauvegarde. Elles disparaissent à la déconnexion, hors ligne, en arrière-plan ou à échéance. L’optimiseur et les tournées déjà validées continuent à utiliser les données locales. L’ancien cache brut connu, les anciens rapprochements fournisseur et les propositions non validées avec provenance distante sont ignorés et écartés des nouveaux exports/restaurations. Les fichiers d’origine, les plans locaux, l’historique des visites et la base locale ne sont pas effacés d’office. Une personne ayant accès au même profil navigateur peut encore inspecter les anciens fichiers/données déjà stockés à cette origine ; l’authentification web ne cloisonne pas des profils partagés sur un même appareil.

Session de 45 minutes ; transactions et sessions actives gardées uniquement en mémoire par l’instance serveur. Un redémarrage impose la reconnexion. L’activation suppose une seule instance sans répartition de la connexion entre réplicas. Déconnexion `POST /auth/airtable/logout` protégée par l’origine exacte, sans effacer IndexedDB ; retour au fonctionnement local. Si l’identité n’est pas configurée, l’application locale continue sans accès métier Airtable. Aucun droit du compte n’est lié à une ressemblance de nom ou au domaine de l’adresse.

Vérification locale (uniquement fournisseur simulé) :

```sh
node scripts/build-pwa.cjs --check
node --test tests/proprietaire-airtable.test.cjs tests/tournee-airtable-api.test.cjs tests/serveur-demo.test.cjs tests/pwa-v47.test.cjs tests/sauvegarde-privee.test.cjs
```

Sources : [Référence OAuth Airtable](https://airtable.com/developers/web/api/oauth-reference), [Identité Airtable](https://airtable.com/developers/web/api/get-user-id-scopes), [en-têtes réseau Railway](https://docs.railway.com/networking/public-networking/specs-and-limits).
