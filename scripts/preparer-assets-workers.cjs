'use strict';
// Réutiliser la liste exacte des fichiers servis par Railway ; jamais la racine du dépôt.
const fs=require('node:fs'),path=require('node:path');
const {FICHIERS}=require('./serveur-demo.cjs');
const racine=path.resolve(__dirname,'..'), destination=path.join(racine,'.workers-assets');
fs.rmSync(destination,{recursive:true,force:true});
fs.mkdirSync(destination,{mode:0o700});
for(const f of FICHIERS){
  if(!/^[A-Za-z0-9_-][A-Za-z0-9._/-]*$/.test(f)||f.split('/').some(x=>x==='.'||x==='..'||!x))throw Error('Chemin inattendu');
  const source=path.join(racine,f), cible=path.join(destination,f);
  if(!fs.lstatSync(source).isFile()||!fs.realpathSync(source).startsWith(racine+path.sep))throw Error('Asset non régulier');
  fs.mkdirSync(path.dirname(cible),{recursive:true});
  fs.copyFileSync(source,cible,fs.constants.COPYFILE_EXCL);
}
