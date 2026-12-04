# Offre Carsystem par quantité

Dans **Catalogue**, ouvre **Offre Carsystem par quantité**. Sans un tarif de vente HT applicable et explicitement confirmé, aucun prix n'est calculé. Le catalogue produits officiel ne fournit pas le tarif de vente ODICOLOR. Les prix d'achat et le catalogue EBP générique ne sont pas repris dans cet outil. Aucun devis EBP n'est créé, aucune communication n'est envoyée.

Le fichier local JSON doit être issu d'un tarif de vente HT dont le libellé, la date du document et la période de validité sont connus. Clés obligatoires, sans champs supplémentaires :

- Racine : `version` 1, `marque` « Carsystem », `nature` « tarif_vente_ht », `devise` « EUR », `source`, `articles`.
- Source : `libelle`, `dateDocument`, `valideDu`, `valideAu`; dates AAAA-MM-JJ réelles et inclusives.
- Article : `reference` imprimée exacte (les minuscules sont acceptées à la saisie ; aucun retrait de ponctuation), `designation`, `unite` du tarif (ex. boîte, bidon, lot), `paliers`.
- Palier : `quantiteMin` entière dans l'unité de l'article et `puHtCentimes` entier positif pour **une unité tarifaire**. Paliers triés croissants sans doublon ; le plus haut seuil atteint s'applique à l'ensemble de la quantité. Ne pas importer une offre progressive par tranches, une quantité de pièces par carton comme seuil tarifaire ou des conditions client non reproduites.
- Importer le document, vérifier sa provenance, puis confirmer localement. Un mauvais import ne remplace pas le tarif précédent. Hors période ou si le premier palier n'est pas atteint, aucun prix n'est affiché.

Le fichier reste dans le stockage local du téléphone, susceptible d'être inclus dans une sauvegarde chiffrée ODICOLOR. Il n'est ni inclus dans les sources, ni téléversé. Ne jamais utiliser un document d'achat, un prix estimé, une capture illisible ou un document sans autorisation de vente.
