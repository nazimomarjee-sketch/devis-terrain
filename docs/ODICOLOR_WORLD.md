# ODICOLOR WORLD — territoire commercial immersif (chantier ODICOLOR 2.0)

Branche isolée : `claude/odicolor-world-t1rfsf` (partie de `claude/charlie-tournees-optimizer-t1rfsf`, jamais fusionnée). **Aucune donnée réelle dans ce dépôt public : tout ce qui suit est testé sur des données FICTIVES.** Budget supplémentaire : 0 €. Rien n'est écrit dans EBP, Airtable, le coffre ou la feuille de Laurent.

## 1. Statut honnête
| Étape | Statut |
|---|---|
| Développé | Page `bureau/world/world.html` : 3 modes (Terrain, Ville, Commandement), recherche, navigation Île-de-France › département › commune › garage, panneau de commune, résumé de fiche, barre CHARLIE (5 demandes), tournée du jour par fichier, animations désactivables, retour à la carte classique |
| Testé | Oui, **en émulation** Chromium (Galaxy S9+ et PC) : 28 vérifications navigateur + 8 tests Node, suite du dépôt 612 tests / 0 échec / 2 ignorés |
| Validé sur appareils réels | **Non.** Ni le vrai Samsung, ni le vrai PC Windows |
| Opérationnel | **Non.** Données réelles non branchées ; CHARLIE non relié ; enregistrement de visite en 4 touches non fait |

## 2. Audit de l'existant (avant toute modification)
- **Carte du téléphone** `carte-v48.js` : sans fond de carte externe, garages placés sur le centre de leur commune (GPS s'il existe), regroupement par grille, zoom/déplacement purs. **Réutilisée** (cadrage, zoom, déplacement).
- **Bureau** `bureau/index.html` : Ville, carte par département (Leaflet), marché SIRENE, fiche commerciale, import de sauvegarde et d'EBP. **Non réécrit.**
- **Ville LEGO isométrique** `bureau/ville/` (modèle `modele-commune.js`, dessin `dessin-iso.js`, vue `vue-commune.js`) : déjà en 2,5D SVG, 1 bâtiment = 1 établissement, 4 couleurs, personnages, plan schématique. **Réutilisée telle quelle** comme mode Ville ; son rendu n'est pas modifié.
- **Données** : `ModeleCommune.construire` rassemble Terrain, EBP, Airtable, SIRENE sans doublon ni rapprochement incertain ; `CaFacture` calcule le CA ; `charlie-carte.js` lit une tournée `charlie-tournee/v1`.
- **Base de référence** : suite du dépôt 605 tests, 603 réussis, 2 ignorés, 8 s. Captures « avant » : `docs/world/captures/avant-*.png`.
- **Changement dans le code existant** : une seule garde dans `bureau/charlie-carte.js` (la page hôte sans interface de suivi n'exécute pas l'écran de suivi) ; une liste de fichiers dans `scripts/serveur-demo.cjs`.

## 3. Architecture (réversible)
Couche de LECTURE au-dessus du modèle existant, séparée de la représentation graphique :
`world-modele.js` (statuts, indicateurs avec provenance, réponses de CHARLIE, résumé de fiche ; logique pure) → `world.js` (interface) → `world.css`.
Retour immédiat : lien « Carte classique » (Bureau) ; supprimer `bureau/world/` suffit à tout retirer. **Aucune nouvelle bibliothèque** : SVG natif (pas de WebGL ni Three.js : la 3D n'apporterait pas de valeur mesurable, la Ville isométrique existe déjà).
Statut principal d'un établissement : client actif (vert) · prospect (bleu) · client dormant (orange) · non qualifié (gris). **Risque (rouge) et opportunité prioritaire (violet) sont des pastilles** qui n'écrasent jamais le statut. Risque = compte bloqué dans EBP seulement ; opportunité = prospect dont l'activité carrosserie est **confirmée** et sans visite enregistrée (règle de départ, réglable). Un établissement connu seulement par l'annuaire reste « non qualifié ».

## 4. Compétences Universal Modder (MIT, audit en lecture seule du 29/11/2026 ; rien installé)
Dépôt : plugin Claude Code pour modder des jeux PC ; 1 hook de démarrage (ajoute `bin/` au PATH), 1 serveur MCP (`mcp.fal.ai`, clé payante) ; télémétrie non trouvée ; code Python du CLI et licences par dossier non lus.
| Compétence | Utilité pour ODICOLOR | Décision |
|---|---|---|
| game-recon | Méthode : écrire un plan avant de coder | **Adaptée** (§2 de ce document) |
| game-research-websearch | Recherche préalable avec archives | **Adaptée** : recherche d'existant avant construction (déjà notre règle) |
| mod-any-game | Tranche verticale d'abord, vérification dans l'application réelle, disjoncteur après 3 échecs identiques | **Adaptée** : prototype d'une commune, essais navigateur, 3 essais max |
| asset-pipeline | Lire le format cible depuis l'existant | **Adaptée** : `dessin-iso.js` réutilisé, aucun nouvel actif |
| showcase-video | Scénario reproductible de démonstration | **Adaptée** : les essais navigateur sont le scénario ; vidéo non produite |
| share-field-notes | Notes de terrain symptôme → cause → correctif | **Adaptée en interne** (§7), aucune publication |
| fal-assets | Génération d'images (service payant, clé) | **Rejetée** : 0 € |
| reverse-engineering, mashup-mods, port-a-mod, game-automation | Rétro-ingénierie, injection, contrôle clavier/souris | **Rejetées** : hors sujet et risque |
| publish-mod | Publication externe | **Rejetée** |

## 4 bis. Équipe (agents de développement, distincts des Oompa Loompa)
Architecte, cartographe, directeur artistique, développeur graphique, agent commercial, agent DATA, agent UX, agent QA et avocat du diable ont été tenus par cette session de développement (aucun nouvel agent créé ; les Oompa Loompa de CHARLIE ne sont pas sollicités). Les 8 Oompa Loompa apparaissent comme pastilles grisées « connexion non établie » : aucune activité n'est inventée.

## 5. Tests et mesures (émulation, indicatifs)
- Conservation : chaque établissement apparaît une fois, aucun perdu ni doublon (Node, 485 établissements de démonstration et 1 500 / 5 000 fictifs).
- Aucune mutation des données d'entrée ; aucune requête d'écriture ; aucune ressource externe ; aucune erreur de console.
- Samsung : actions principales ≥ 72 px CSS ; police à 200 % sans débordement horizontal ; animations désactivables ; retour à la carte classique.
- Charge (PC émulé) : 1 500 établissements → premier rendu 3 ms, déplacement 35 ms, zoom 42 ms ; 5 000 → 4 ms, 35 ms, 39 ms (`docs/world/mesures.json`).
- Connexion faible (3G lente émulée) : WORLD utilisable en 8,7 s ; la page Bureau classique en 20,7 s.
- **CA affiché = CA du Bureau** : une divergence (35 000 € contre 33 670 €, avoirs non déduits) a été trouvée pendant le contrôle puis corrigée en réutilisant `CaFacture`.
- Captures après : `docs/world/captures/apres-*.png`.

## 6. Rapport de l'avocat du diable (module du cockpit, dossier d'affirmations)
| Question | Réponse |
|---|---|
| Améliore-t-elle réellement mon travail ? | **Non démontré** : aucun usage réel, aucune mesure de gain. Objection importante |
| Plus simple à utiliser ? | **Non démontré** ; l'enregistrement d'une visite en 4 touches n'est PAS fait (la vue est en lecture seule) : objection importante |
| La 3D apporte-t-elle une valeur ? | Pas de 3D ajoutée ; la Ville 2,5D existante est conservée, sa valeur n'est pas mesurée |
| Fonctionnalités détruites ou dupliquées ? | Aucune perdue (suite verte) ; une duplication de calcul du CA a été éliminée |
| Informations exactes ? | Données de démonstration seulement ; marge, encaissements, impayés, potentiel, évolution : « indisponible » |
| Performances ? | Acceptables en émulation ; non mesurées sur vrais appareils |
| Risque financier ? | Aucun : lecture seule, aucun envoi, aucune écriture |
| Retour arrière ? | Oui : lien « Carte classique », suppression de `bureau/world/` |
| Données réelles protégées ? | Aucune donnée réelle chargée ; page servie derrière mot de passe dans la démonstration privée |
| Gadget ou outil ? | **Risque réel** tant que l'utilisateur n'a pas essayé : seul son essai physique tranche |
**Verdict : livraison en environnement de test possible ; mise en production BLOQUÉE** (1 critique : déclaration sans validation humaine ; 3 importantes ci-dessus).

## 7. Notes de terrain (erreur → cause → correctif)
- Sélecteur `[data-mode=…]` ambigu (la balise `body` portait le même attribut) → `data-vue`.
- Débordement horizontal à 200 % de police → libellés qui passent à la ligne, options repliables.
- CA divergent du Bureau → réutilisation de `CaFacture`, jamais de second calcul.

## 8. Limites et suite (backlog)
Données réelles non branchées (le Bureau les charge via sauvegarde du téléphone et exports EBP ; branchement à faire après validation) · enregistrement de visite en 4 touches (écriture : hors périmètre lecture seule) · CHARLIE connecté au service (aujourd'hui : réponses calculées sur les données, pas d'agent) · voix · positions précises (aujourd'hui centre de commune) · fiche complète : lien vers le Bureau, pas d'ouverture directe.

## 9. Procédure de validation sur tes appareils
1. Ouvre le lien de démonstration privée (identifiants déjà en ta possession) puis `/bureau/world/world.html`, ou lance en local : `node scripts/serveur-demo.cjs` avec `DEMO_USER` et `DEMO_PASS` (12 caractères minimum).
2. Samsung : vérifie que les trois boutons de mode se touchent facilement d'une main, que la carte reste lisible, qu'« Options › Animations » coupe les animations, que « Carte classique » te ramène au Bureau.
3. Touche une bulle, ouvre la commune, passe en Ville, ouvre un garage : tu dois voir un résumé « Non renseigné » plutôt qu'une invention.
4. Dis-moi : est-ce plus utile que la carte classique, oui ou non ? Sans ta réponse, WORLD reste un prototype.
