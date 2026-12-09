'use strict';
// Assets de l'application Commandes : liste fermée de fichiers, aucune donnée, jamais la racine du dépôt.
const fs=require('node:fs'),path=require('node:path');
const racine=path.resolve(__dirname,'..'),destination=path.join(racine,'.commandes-assets');
const FICHIERS={'index.html':'commandes-app/index.html','app.js':'commandes-app/app.js','app.css':'commandes-app/app.css','sw.js':'commandes-app/sw.js','manifest.webmanifest':'commandes-app/manifest.webmanifest','icon.svg':'commandes-app/icon.svg','sync.js':'commandes-sync.js','commandes-magasin.js':'commandes-magasin.js'};
fs.rmSync(destination,{recursive:true,force:true});fs.mkdirSync(destination,{mode:0o700});
for(const [cible,source] of Object.entries(FICHIERS)){
  const s=path.join(racine,source);
  if(!fs.lstatSync(s).isFile())throw Error('Asset non régulier : '+source);
  fs.copyFileSync(s,path.join(destination,cible),fs.constants.COPYFILE_EXCL);
}
console.log('Assets Commandes prêts :',Object.keys(FICHIERS).length);
