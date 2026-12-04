'use strict';
// Lecture volontaire et éphémère. Aucun identifiant, fichier ou résultat ne rejoint la sauvegarde locale.
(function(racine){
  const HASH='#/fiches-airtable', BASE='/api/fiches-airtable', SESSION='/auth/airtable/session';
  const ID=/^rec[A-Za-z0-9]{14}$/, ATT=/^att[A-Za-z0-9]{14}$/;
  const IMAGE=/^image\/(?:jpeg|png|webp)$/;
  const txt=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
  const compte=(x)=>Number.isInteger(x)&&x>=1&&x<=30;
  let panneauCourant;
  function ouvrir({h,montrer}){
    panneauCourant?.();
    const bouton=(texte,onclick)=>h('button',{class:'btn gros',type:'button',onclick},texte);
    const retour=h('a',{class:'btn sec',href:'#/clients'},'Retour aux clients du téléphone');
    const statut=h('p',{class:'mut',role:'status'},'Photos Airtable privées, en ligne uniquement.');
    const zone=h('div',{class:'carte'},statut);
    const donnees=h('div');
    let url=null, courant=null, operation=0, controller=new AbortController(), expire=0, heure;
    const visible=()=>panneauCourant===quitter&&zone.isConnected&&location.hash===HASH&&!document.hidden&&navigator.onLine;
    function effacerImage(){if(url){URL.revokeObjectURL(url);url=null;}}
    function annuler(){
      ++operation;
      controller.abort();controller=new AbortController();effacerImage();
      clearTimeout(heure);expire=0;courant=null;
    }
    function accueil(message){
      annuler();donnees.replaceChildren();
      statut.textContent=message||'Photos Airtable privées, en ligne uniquement.';
      zone.replaceChildren(statut,bouton('Voir les fiches avec photos',lister),
        h('a',{class:'btn sec',href:'/bureau/connexion'},'Ouvrir la connexion propriétaire'));
    }
    function quitter(){
      annuler();donnees.replaceChildren();zone.replaceChildren();
      removeEventListener('hashchange',navigation);removeEventListener('pagehide',enArriere);
      removeEventListener('offline',horsLigne);document.removeEventListener('visibilitychange',visibilite);
      if(panneauCourant===quitter)panneauCourant=null;
    }
    function navigation(){if(location.hash!==HASH)quitter();}
    function enArriere(){accueil('Les fiches et les photos ont été masquées.');}
    function visibilite(){if(document.hidden)enArriere();}
    function horsLigne(){accueil('Hors connexion : aucune photo Airtable n’est affichée.');}
    panneauCourant=quitter;
    addEventListener('hashchange',navigation);addEventListener('pagehide',enArriere);
    addEventListener('offline',horsLigne);document.addEventListener('visibilitychange',visibilite);
    accueil();montrer('Fiches Airtable avec photos',h('h2',{},'Fiches Airtable avec photos'),zone,donnees,retour);
    const options=(signal,accept)=>({credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal,headers:{Accept:accept}});
    async function json(r){
      if(!r.ok||!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')||''))throw Error();
      const raw=await r.text();if(raw.length>64000)throw Error();
      return JSON.parse(raw);
    }
    async function ouvrirSession(){
      const debut=Date.now();
      const reponse=await json(await fetch(SESSION,options(AbortSignal.any([controller.signal,AbortSignal.timeout(6000)]),'application/json')));
      const s=reponse.secondesRestantes;
      if(reponse.active!==true||reponse.disponible!==true||!Number.isInteger(s)||s<2||s>2700)throw Error();
      return debut+(s-1)*1000;
    }
    function valid(g){return visible()&&g===operation;}
    async function lire(path,mode='json'){
      if(!visible())return null;
      const g=++operation;
      controller.abort();controller=new AbortController();
      try{
        const limite=await ouvrirSession();
        if(!valid(g)||limite<=Date.now())return null;
        expire=Math.min(expire||Infinity,limite);
        clearTimeout(heure);heure=setTimeout(()=>accueil('Session expirée : les photos ont été masquées.'),expire-Date.now());
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(mode==='image'?22000:14000)]);
        const r=await fetch(path,options(signal,mode==='image'?'image/jpeg, image/png, image/webp':'application/json'));
        if(!valid(g)||Date.now()>=expire)return null;
        if(!r.ok){
          if(r.status===401||r.status===403){accueil('Connexion propriétaire requise.');return null;}
          return {erreur:true,absent:r.status===404};
        }
        let resultat;
        if(mode==='image'){
          if(!IMAGE.test(r.headers.get('Content-Type')||''))throw Error();
          const blob=await r.blob();if(!blob.size||blob.size>8*1024*1024)throw Error();
          resultat={blob};
        }else resultat=await json(r);
        return valid(g)&&Date.now()<expire?resultat:null;
      }catch{
        if(valid(g))accueil('Connexion propriétaire ou lecture Airtable indisponible. Réessaie en ligne.');
        return null;
      }
    }
    async function lister(){
      accueil('Ouverture des fiches privées…');
      zone.replaceChildren(statut);
      const r=await lire(BASE);
      if(!r)return;
      if(r.erreur||!Array.isArray(r.fiches)||r.fiches.length>80||r.fiches.some(x=>!ID.test(x?.id||'')||!txt(x.nom,180)||!compte(x.total))){
        accueil(r.absent?'Photos Airtable non activées sur cette version.':'Liste des fiches indisponible.');return;
      }
      statut.textContent=r.fiches.length?r.fiches.length+' fiche(s) Airtable avec photos.':'Aucune fiche Airtable avec photo.';
      zone.replaceChildren(statut,h('p',{class:'mut'},'Ces fiches Airtable sont séparées de tes clients enregistrés sur le téléphone.'),
        bouton('Fermer les fiches privées',()=>accueil('Les fiches et les photos ont été masquées.')));
      r.fiches.sort((a,b)=>a.nom.localeCompare(b.nom,'fr'));
      donnees.replaceChildren(...r.fiches.map(f=>h('section',{class:'carte'},
        bouton(f.nom+(txt(f.ville,120)?' · '+f.ville:''),()=>fiche(f.id)),
        h('p',{class:'mut'},f.total+' photo(s)'))));
    }
    async function fiche(id){
      if(!ID.test(id)||!visible())return;
      courant=null;effacerImage();donnees.replaceChildren();
      statut.textContent='Ouverture de la fiche…';
      const f=await lire(BASE+'/'+id);
      if(!f)return;
      if(f.erreur||f.id!==id||!txt(f.nom,180)||!compte(f.total)||!Array.isArray(f.photos)||
          f.photos.length>f.total||f.photos.some(x=>!ATT.test(x?.id||''))){
        accueil('Cette fiche Airtable est indisponible.');return;
      }
      courant=id;
      statut.textContent='Fiche Airtable · lecture seule';
      zone.replaceChildren(statut,bouton('Retour aux fiches Airtable',lister),
        bouton('Fermer la fiche privée',()=>accueil('Les fiches et les photos ont été masquées.')));
      const affichage=h('div',{role:'status','aria-live':'polite'});
      donnees.replaceChildren(h('section',{class:'carte'},h('h2',{},f.nom),txt(f.ville,120)?h('p',{},f.ville):null,
        h('p',{},f.photos.length+' photo(s) ouvrable(s) sur '+f.total+'.'),
        f.photos.length<f.total?h('p',{class:'mut'},'Les autres pièces jointes ne sont pas affichables dans cet aperçu.'):null,
        ...f.photos.map((a,i)=>bouton('Voir la photo '+(i+1),()=>image(id,a.id,i+1,affichage))),affichage));
    }
    async function image(id,att,num,zoneImage){
      if(id!==courant||!ID.test(id)||!ATT.test(att)||!visible())return;
      effacerImage();zoneImage.replaceChildren(h('p',{},'Chargement de la photo…'));
      const r=await lire(BASE+'/'+id+'/photo/'+att,'image');
      if(!r||id!==courant||!zoneImage.isConnected)return;
      if(r.erreur||!r.blob){zoneImage.replaceChildren(h('p',{},'Cette photo est indisponible.'));return;}
      url=URL.createObjectURL(r.blob);
      const photo=h('img',{src:url,alt:'Photo terrain '+num,style:'width:100%;height:auto;max-height:70vh;object-fit:contain'});
      photo.addEventListener('error',()=>{if(photo.isConnected){effacerImage();zoneImage.replaceChildren(h('p',{},'Cette photo ne peut pas être affichée.'));}});
      zoneImage.replaceChildren(photo,bouton('Masquer la photo',()=>{effacerImage();zoneImage.replaceChildren();}));
    }
  }
  racine.ODICOLOR_FICHES_AIRTABLE={ouvrir};
})(window);
