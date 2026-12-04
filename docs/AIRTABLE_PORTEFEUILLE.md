# Portefeuille ODICOLOR : relevé agrégé en consultation privée

Le relevé apparaît dans `#/charlie`, rubrique « Connexion propriétaire et feuille de Laurent », bouton « Lire le CA du portefeuille ». Exemples pour CHARLIE : « Quel est le chiffre du portefeuille ? », « Et pour le mois de décembre ? ». « Quel est mon CA facturé ? » reste une autre question, fondée sur les factures et avoirs saisis sur le téléphone. Les deux valeurs ne sont jamais fusionnées.

Le serveur lit un seul lot de la table Airtable Imports EBP approuvé par le responsable. Il demande uniquement `Total HT EBP`, `Statut contrôle` et, si explicitement activé, `Décembre HT`. Le lot doit encore porter `À contrôler`. Aucune note, période libre, facture, nom de client ni ligne de fichier n’entre dans cette réponse. La lecture se fait en ligne, derrière la session propriétaire, sans stockage sur le téléphone ni cache du service worker. Déconnexion, échéance, retour en arrière-plan et perte du réseau masquent le panneau et les réponses qui utilisaient ce relevé.

## Variables du service, sans valeurs inscrites au dépôt

- `ODICOLOR_AIRTABLE_IMPORTS_EBP` : identifiant vérifié de la table d’imports de la base ODICOLOR.
- `ODICOLOR_AIRTABLE_PORTEFEUILLE_LOT` : identifiant exact du seul lot approuvé. Si absent, invalide ou non retrouvé, aucun autre lot n’est utilisé.
- `ODICOLOR_PORTEFEUILLE_DEPUIS` : année civile de début du périmètre **annoncé** par le propriétaire.
- `ODICOLOR_PORTEFEUILLE_ANNEE_FICHIER` : année civile réellement présente dans le fichier, relevée indépendamment ; ni interpolation, ni preuve du début annoncé. La date d’arrêté du fichier est indiquée inconnue.
- `ODICOLOR_AIRTABLE_PORTEFEUILLE_DECEMBRE_ACTIF=oui` seulement après contrôle de la colonne dédiée de type devise `Décembre HT` de ce lot. Sans colonne contrôlée ou sans montant présent, décembre reste provisoire et aucun montant n’est inventé.
- Utiliser le jeton de lecture Airtable du site (`data.records:read` sur la seule base autorisée) et la configuration habituelle du propriétaire. Ne jamais donner de jeton au navigateur ni coucher un identifiant réel dans le dépôt.

Le code ne valide pas le statut Airtable, ne change pas la table, n’écrit pas de total ailleurs et ne change pas l’indicateur de CA vérifié dans le briefing général. Vérifier via les scénarios synthétiques `node --test tests/portefeuille-airtable.test.cjs tests/proprietaire-airtable.test.cjs tests/charlie-dialogue-v51.test.cjs`.

Les tests navigateur synthétiques de `tests/charlie-dialogue-v51-browser.cjs` vérifient également la consultation et l’effacement d’affichage à la déconnexion. Référence publique : [List records, filtre et projection des champs](https://airtable.com/developers/web/api/list-records).
