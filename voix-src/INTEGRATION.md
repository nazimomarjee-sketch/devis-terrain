# Pack eSpeak NG de lecture vocale française (facultatif, version 1)

Ce package ne contient aucun modèle ni moteur de reconnaissance vocale. Le micro
natif, lorsqu’il est explicitement local, ne change pas. La lecture native
française strictement locale est utilisée tant que le Worker eSpeak NG français
`fr+m3` n’a pas été explicitement chargé. Le choix eSpeak prend alors priorité. Le cache opt-in
contient les binaires publics vérifiés, jamais la réponse, du texte ou de l'audio.
Le Worker est arrêté à la sortie, au masquage et à la fermeture de l’écran.

Le point de montage `/voix-fr/v1/` est réservé au propriétaire. Aucun actif
n'est ajouté au shell ou déployé par défaut. Assembler séparément les seuls
fichiers du manifeste, puis lancer
`ODICOLOR_VOIX_FR_DOSSIER=/chemin/controle node scripts/preparer-assets-workers.cjs`.
Le paquet refuse tout fichier manquant, répertoire inattendu, taille/empreinte
incorrecte ou fichier supérieur à 25 Mio. Activer ensuite le flag optionnel
`ODICOLOR_CF_VOIX_FR_ACTIF=oui` seulement après qualification.
Les scripts reçoivent un CSP Worker dédié (WASM permis, réseau interdit).
Ne pas relâcher la règle du document ni publier ce package avec des données métier.

GPL-3.0-or-later : rendre chaque fichier de redistribution exact du manifeste
accessible aux mêmes destinataires, indépendamment de l’actif exécutable. Les
liens directs protégés sont dans le sous-panneau **Licence et sources eSpeak NG**.
Les archives, `manifest.json`, les sommes, les mentions GPL et Debian et le script
de reconditionnement `repack-french-data.sh` accompagnent le paquet. Le document
`ESPEAK-SOURCE.md` explique l’assemblage. Le Worker est un programme distinct
échangeant des messages texte/PCM avec ODICOLOR, non lié au code applicatif.
