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
const packSource=process.env.ODICOLOR_VOIX_FR_DOSSIER;
if(packSource){
  const crypto=require('node:crypto'), manifest=require('../voix-src/pack.json');
  const emplacement=fs.realpathSync(packSource), dossier=path.join(destination,'voix-fr','v1');
  fs.mkdirSync(dossier,{mode:0o700,recursive:true});
  try {
    for(const [nom,e] of Object.entries(manifest)){
      if(!/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(nom)||e.chemin!=='/voix-fr/v1/'+nom)throw Error('Chemin du pack vocal inattendu');
      const source=path.join(emplacement,nom), stat=fs.lstatSync(source);
      if(!stat.isFile()||fs.realpathSync(source)!==source||stat.size!==e.octets||stat.size>=25*1024*1024)throw Error('Fichier du pack vocal invalide');
      const octets=fs.readFileSync(source);
      if(crypto.createHash('sha256').update(octets).digest('hex')!==e.sha256)throw Error('Empreinte du pack vocal invalide');
      fs.writeFileSync(path.join(dossier,nom),octets,{flag:'wx'});
    }
  }catch(e){fs.rmSync(dossier,{recursive:true,force:true});throw e;}
}
