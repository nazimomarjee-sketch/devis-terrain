# Structure Airtable « Commandes magasin » — PRÉPARÉE, NON CRÉÉE

Base `appcCJdGcilTqKZYE`. Aucune table créée, aucune donnée modifiée. À créer seulement après accord du propriétaire (création de table = écriture dans la base réelle).

Rôle : **pilotage commercial en lecture** (suivi des commandes par compte). Le serveur de commandes reste la source de vérité ; EBP reste la référence des devis et factures. Jamais de montant « facturé » issu d'Airtable.

| Champ | Type | Contenu |
|---|---|---|
| Numéro | Texte (clé) | CMD-… (identifiant serveur, unique) |
| Compte lié | Lien → Comptes | fiche du garage (jamais de fusion automatique) |
| Statut | Choix unique | À envoyer, Transmise, Confirmée par Mohamed, En préparation, Prête, Livrée, Facturée dans EBP |
| Urgence | Choix unique | normale, urgente |
| Total HT | Nombre (2 déc.) | vide si « Prix à confirmer » |
| Produits | Texte long | références × quantités |
| Indisponibilités | Texte long | signalées par le magasin |
| Date de transmission / confirmation / livraison | Date-heure | déclarées par le serveur |
| Preuve de remise | Texte | nom + n° de bon |
| Référence EBP | Texte | seulement si pièce EBP rapprochée |

Synchronisation prévue (non implémentée) : le serveur pousse un enregistrement par commande (upsert sur « Numéro », jamais de suppression, jamais d'écrasement d'un champ saisi à la main). Elle s'activera derrière un interrupteur désactivé par défaut, après validation du schéma.
