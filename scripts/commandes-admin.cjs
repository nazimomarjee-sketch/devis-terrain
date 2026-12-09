#!/usr/bin/env node
'use strict';
// Administration de l'application Commandes (appareils, révocation, audit, sauvegarde). Le jeton d'administration n'est JAMAIS dans le dépôt :
//   export ODICOLOR_ADMIN_TOKEN=...   (secret choisi par le propriétaire ; son empreinte SHA-256 est le secret Cloudflare ODICOLOR_ADMIN_HASH)
//   export ODICOLOR_COMMANDES_URL=https://<worker>.workers.dev
// Usage : creer-secret | appareil <vendeur|magasin|ebp|direction> <utilisateur> "<nom>" | appareils | revoquer <id> | audit | sauvegarde <fichier> | restaurer <fichier>
const fs=require('node:fs'),crypto=require('node:crypto');
const [,,cmd,...args]=process.argv,MAG=process.env.ODICOLOR_MAGASIN||'M1';
if(cmd==='creer-secret'){ // génère un jeton d'administration et affiche son empreinte (à enregistrer : wrangler secret put ODICOLOR_ADMIN_HASH)
  const t=crypto.randomBytes(32).toString('hex'),h=crypto.createHash('sha256').update(t).digest('hex');
  console.log('Jeton d’administration (à garder hors dépôt, affiché une fois) :\n'+t+'\n\nEmpreinte à enregistrer comme secret ODICOLOR_ADMIN_HASH :\n'+h);process.exit(0);
}
const base=process.env.ODICOLOR_COMMANDES_URL,jeton=process.env.ODICOLOR_ADMIN_TOKEN;
if(!/^https:\/\/[a-z0-9.-]+$/.test(base||'')||!jeton){console.error('Définir ODICOLOR_COMMANDES_URL (https) et ODICOLOR_ADMIN_TOKEN.');process.exit(2);}
async function appel(m,chemin,corps){
  const r=await fetch(base+'/admin/'+MAG+chemin,{method:m,headers:{authorization:'Bearer '+jeton,'content-type':'application/json'},body:corps?JSON.stringify(corps):undefined});
  const j=await r.json();if(!r.ok){console.error('Refusé ('+r.status+') :',j.erreur||'');process.exit(1);}return j;
}
(async()=>{
  if(cmd==='appareil'){const [role,utilisateur,nom]=args;const j=await appel('POST','/appareils',{role,utilisateur,nom});
    console.log('Appareil créé : '+j.id+'\nLien personnel à ouvrir UNE FOIS sur l’appareil concerné (le jeton n’est pas conservé côté serveur) :\n'+base+'/#/appairer/'+j.jeton);}
  else if(cmd==='appareils')console.table((await appel('GET','/appareils')).appareils);
  else if(cmd==='revoquer'){console.log(await appel('POST','/revoquer',{id:args[0]}));}
  else if(cmd==='audit')console.log(JSON.stringify((await appel('GET','/audit')).audit,null,1));
  else if(cmd==='sauvegarde'){const j=await appel('GET','/sauvegarde');fs.writeFileSync(args[0],JSON.stringify(j),{mode:0o600,flag:'wx'});console.log('Sauvegarde écrite (confidentielle, hors dépôt) :',args[0],'empreinte',j.empreinte.slice(0,12));}
  else if(cmd==='restaurer'){console.log(await appel('POST','/restaurer',{sauvegarde:JSON.parse(fs.readFileSync(args[0],'utf8')),confirmer:'RESTAURER'}));}
  else{console.error('Commande inconnue.');process.exit(2);}
})();
