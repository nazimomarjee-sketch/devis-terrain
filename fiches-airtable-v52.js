'use strict';
// Lecture volontaire et éphémère. Aucun identifiant, fichier ou résultat ne rejoint la sauvegarde locale.
(function(racine){
  const HASH='#/fiches-airtable', BASE='/api/fiches-airtable', COMPTES='/api/comptes-airtable', SESSION='/auth/airtable/session';
  const ID=/^rec[A-Za-z0-9]{14}$/, ATT=/^att[A-Za-z0-9]{14}$/;
  const IMAGE=/^image\/(?:jpeg|png|webp)$/;
  const txt=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
  const compte=(x)=>Number.isInteger(x)&&x>=1&&x<=30;
  let panneauCourant;
  function ouvrir({h,montrer,montage,commande}){
    const principal=!!montage, hash=principal?'#/clients':HASH, API=principal?COMPTES:BASE;
    const source=principal?'Fiches Airtable':'Fiches Airtable avec photos';
    const nomFiche=f=>txt(f.nom,180)?f.nom:'Établissement non renseigné';
    const etat=f=>txt(f.statut,60)?f.statut:'Statut non renseigné';
    panneauCourant?.();
    const bouton=(texte,onclick)=>h('button',{class:'odic-fiche-control',type:'button',onclick},texte);
    const retour=h('a',{class:'btn sec',href:'#/clients'},'Retour aux clients du téléphone');
    const statut=h('p',{class:'mut',role:'status'},'Photos Airtable privées, en ligne uniquement.');
    const zone=h('div',{class:'carte odic-fiche-zone'},statut);
    const donnees=h('div'), pied=h('div');
    let url=null, courant=null, operation=0, chargees=new Set(), curseurs=new Set(), controller=new AbortController(), expire=0, heure;
    const visible=()=>panneauCourant===quitter&&zone.isConnected&&location.hash===hash&&!document.hidden&&navigator.onLine;
    function effacerImage(){if(url){URL.revokeObjectURL(url);url=null;}}
    function annuler(){
      ++operation;
      controller.abort();controller=new AbortController();effacerImage();
      clearTimeout(heure);expire=0;courant=null;
    }
    function accueil(message){
      annuler();montage?.classList.remove('odic-fiche-montage-detail');zone.classList.remove('odic-fiche-zone-detail');donnees.replaceChildren();pied.replaceChildren();chargees=new Set();curseurs=new Set();
      statut.textContent=message||(principal?'Tes clients et prospects Airtable, en ligne uniquement.':'Photos Airtable privées, en ligne uniquement.');
      zone.replaceChildren(statut,bouton(principal?'Afficher les fiches Airtable':'Voir les fiches avec photos',()=>lister()),
        h('a',{class:'btn sec',href:'/bureau/connexion'},'Ouvrir la connexion propriétaire'));
    }
    function quitter(){
      annuler();montage?.classList.remove('odic-fiche-montage-detail');donnees.replaceChildren();pied.replaceChildren();zone.replaceChildren();
      removeEventListener('hashchange',navigation);removeEventListener('pagehide',enArriere);
      removeEventListener('offline',horsLigne);document.removeEventListener('visibilitychange',visibilite);
      if(panneauCourant===quitter)panneauCourant=null;
    }
    function navigation(){if(location.hash!==hash)quitter();}
    function enArriere(){accueil('Les fiches et les photos ont été masquées.');}
    function visibilite(){if(document.hidden)enArriere();}
    function horsLigne(){accueil('Hors connexion : aucune photo Airtable n’est affichée.');}
    panneauCourant=quitter;
    addEventListener('hashchange',navigation);addEventListener('pagehide',enArriere);
    addEventListener('offline',horsLigne);document.addEventListener('visibilitychange',visibilite);
    accueil();
    if(principal){
      montage.replaceChildren(h('h2',{},source),zone,donnees,pied);
    }else montrer(source,h('h2',{},source),zone,donnees,pied,retour);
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
      let autorisee=false;
      try{
        const limite=await ouvrirSession();
        if(!valid(g)||limite<=Date.now())return null;
        expire=Math.min(expire||Infinity,limite);
        clearTimeout(heure);heure=setTimeout(()=>accueil('Session expirée : les photos ont été masquées.'),expire-Date.now());
        autorisee=true;
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(mode==='json'?14000:22000)]);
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
        if(mode==='image'&&autorisee&&valid(g)&&Date.now()<expire)return {erreur:true};
        if(valid(g))accueil('Connexion propriétaire ou lecture Airtable indisponible. Réessaie en ligne.');
        return null;
      }
    }
    async function lister(curseur){
      const suivante=principal&&typeof curseur==='string';
      if(suivante){
        if(!/^[A-Za-z0-9_-]{1,216}$/.test(curseur)||curseurs.has(curseur)||curseurs.size>=20)return;
        pied.replaceChildren();
      }else{
        accueil('Ouverture des fiches privées…');
        zone.classList.remove('odic-fiche-zone-detail');zone.replaceChildren(statut);
      }
      const r=await lire(API+(suivante?'/page/'+curseur:''));
      if(!r)return;
      if(r.erreur||!Array.isArray(r.fiches)||r.fiches.length>(principal?25:80)||
          r.fiches.some(x=>!ID.test(x?.id||'')||(!principal&&(!txt(x.nom,180)||!compte(x.total))))||
          (principal&&r.suite!==null&&!/^[A-Za-z0-9_-]{1,216}$/.test(r.suite||''))){
        if(suivante){
          statut.textContent='Impossible de charger la suite.';
          pied.replaceChildren(bouton('Réessayer la page suivante',()=>lister(curseur)));
        }else accueil(r.absent?'Les fiches Airtable ne sont pas activées sur cette version.':'Liste des fiches indisponible.');
        return;
      }
      if(suivante)curseurs.add(curseur);
      if(!principal)r.fiches.sort((a,b)=>a.nom.localeCompare(b.nom,'fr'));
      for(const f of r.fiches){
        if(chargees.has(f.id))continue;
        chargees.add(f.id);
        donnees.append(h('section',{class:'carte odic-fiche-ligne'},
          bouton(nomFiche(f)+(txt(f.ville,120)?' · '+f.ville:''),()=>fiche(f.id)),
          h('p',{class:'mut'},principal?etat(f):f.total+' photo(s)')));
      }
      statut.textContent=chargees.size?chargees.size+' fiche(s) Airtable '+(principal?'affichée(s).':'avec photos.'):
        'Aucune fiche Airtable '+(principal?'disponible.':'avec photo.');
      zone.replaceChildren(statut,h('p',{class:'mut'},'Ces fiches Airtable sont séparées de tes clients enregistrés sur le téléphone.'),
        bouton('Fermer les fiches privées',()=>accueil('Les fiches et les photos ont été masquées.')));
      if(principal&&r.suite)pied.replaceChildren(curseurs.has(r.suite)||curseurs.size>=20?
        h('p',{class:'mut'},'Suite non disponible. Recharge la première page pour réessayer.'):
        bouton('Voir plus de fiches Airtable',()=>lister(r.suite)));
    }
    async function fiche(id){
      if(!ID.test(id)||!visible())return;
      courant=null;effacerImage();donnees.replaceChildren();pied.replaceChildren();
      statut.textContent='Ouverture de la fiche…';
      const f=await lire(API+'/'+id,'fiche');
      if(!f)return;
      if(f.erreur||f.id!==id||(!principal&&(!txt(f.nom,180)||!compte(f.total)))||
          !Number.isSafeInteger(f.total)||f.total<0||!Array.isArray(f.photos)||f.photos.length>30||
          f.photos.length>f.total||f.photos.some(x=>!ATT.test(x?.id||''))){
        accueil('Cette fiche Airtable est indisponible.');return;
      }
      courant=id;
      statut.textContent='Fiche Airtable · lecture seule';
      zone.classList.add('odic-fiche-zone-detail');montage?.classList.add('odic-fiche-montage-detail');
      const nav=h('nav',{class:'odic-fiche-nav','aria-label':'Fiche Airtable'},
        h('button',{class:'odic-fiche-control',type:'button','aria-label':'Retour aux fiches Airtable',onclick:()=>lister()},'← Liste'),
        h('button',{class:'odic-fiche-control',type:'button','aria-label':'Fermer la fiche privée',
          onclick:()=>accueil('Les fiches et les photos ont été masquées.')},'Fermer'));
      zone.replaceChildren(statut,nav);
      const adresse=principal&&txt(f.adresse,180)?f.adresse:null;
      const ville=txt(f.ville,120)?f.ville:null;
      const complete=adresse&&/\b\d{5}\s+\p{L}/u.test(adresse)?adresse:
        adresse&&ville&&/^\d{5}\s+\p{L}/u.test(ville)?adresse+' '+ville:null;
      const waze=complete&&/^\d{1,5}\s*(?:bis|ter|[a-z])?\s+.+?\s\d{5}\s+\p{L}/iu.test(complete)?
        h('a',{class:'odic-fiche-control',href:'https://waze.com/ul?navigate=yes&q='+encodeURIComponent(complete),
          target:'_blank',rel:'noopener noreferrer','aria-label':'Ouvrir cette adresse dans Waze'},
          h('span',{'aria-hidden':'true'},'⌖'),'Waze'):null;
      const t=principal&&f.travail&&typeof f.travail==='object'&&!Array.isArray(f.travail)?f.travail:{};
      function numero(v){
        if(!txt(v,35)||!/^\+?[0-9 .()\-]+$/.test(v))return null;
        const brut=v.replace(/[ .()\-]/g,'');
        return /^(?:\+[1-9]\d{6,14}|0\d{9})$/.test(brut)?brut:null;
      }
      const contact=t.contact&&typeof t.contact==='object'?t.contact:null;
      const telContact=numero(contact?.telephone),telFiche=numero(t.telephone),tel=telContact||telFiche;
      const appeler=tel?h('a',{class:'odic-fiche-control',href:'tel:'+tel,'aria-label':'Appeler ce garage'},
        h('span',{'aria-hidden':'true'},'☎︎'),'Appeler'):null;
      const nom=nomFiche(f);
      const initiales=(nom.match(/\p{L}[\p{L}\p{N}]*/gu)||[]).slice(0,2).map(m=>m[0]).join('').toLocaleUpperCase('fr-FR')||'·';
      const hero=h('header',{class:'odic-fiche-hero'}), media=h('div',{class:'odic-fiche-media'});
      const masquer=h('div',{class:'odic-fiche-initiales','aria-hidden':'true'},initiales);
      const meta=h('div',{class:'odic-fiche-titre'},
        h('h2',{},nom),h('div',{class:'odic-fiche-meta'},principal?h('span',{class:'odic-fiche-statut'},etat(f)):null,
          txt(t.segment,60)?h('span',{class:'odic-fiche-segment'},'Segment '+t.segment):null,ville?h('span',{},ville):null));
      hero.append(masquer,media,meta);
      const annonce=h('p',{class:'odic-fiche-legende',role:'status'},f.photos.length?'Chargement de la photo…':'Aucune photo terrain disponible.');
      const galerie=h('div',{class:'odic-fiche-galerie'},annonce);
      let index=0,ouvrirPhoto,precedente,suivante;
      if(f.photos.length){
        ouvrirPhoto=h('button',{class:'odic-fiche-photo-tap',type:'button','aria-label':'Agrandir la photo terrain',
          'aria-expanded':'false',hidden:true,onclick:()=>{
            const agrandie=hero.classList.toggle('odic-fiche-agrandie');
            ouvrirPhoto.setAttribute('aria-expanded',String(agrandie));
            ouvrirPhoto.setAttribute('aria-label',agrandie?'Réduire la photo terrain':'Agrandir la photo terrain');
          }});
        hero.append(ouvrirPhoto);
      }
      function choix(i){
        index=i;
        hero.classList.remove('odic-fiche-agrandie','odic-fiche-avec-photo');
        ouvrirPhoto.hidden=true;ouvrirPhoto.setAttribute('aria-expanded','false');
        ouvrirPhoto.setAttribute('aria-label','Agrandir la photo terrain');
        if(precedente){precedente.disabled=i===0;suivante.disabled=i===f.photos.length-1;}
        image(id,f.photos[i].id,i+1,media,photo=>{
          if(photo){hero.classList.add('odic-fiche-avec-photo');ouvrirPhoto.hidden=false;}
          annonce.textContent=(photo?'Photo terrain ':'Photo indisponible · ')+(i+1)+' / '+f.photos.length;
        },annonce);
      }
      if(f.photos.length>1){
        precedente=h('button',{class:'odic-fiche-control',type:'button','aria-label':'Photo précédente',
          onclick:()=>{if(index>0)choix(index-1);}},'‹');
        suivante=h('button',{class:'odic-fiche-control',type:'button','aria-label':'Photo suivante',
          onclick:()=>{if(index<f.photos.length-1)choix(index+1);}},'›');
        galerie.prepend(precedente);galerie.append(suivante);
      }
      function date(v){
        if(!txt(v,25)||!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(v))return null;
        const j=v.slice(0,10),d=new Date(j+'T12:00:00Z');
        return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===j?d.toLocaleDateString('fr-FR',{timeZone:'UTC'}):null;
      }
      function evenement(x){
        if(!x||typeof x!=='object')return null;
        const j=date(x.date),lib=txt(x.libelle,260)?x.libelle:null,stat=txt(x.statut,75)?x.statut:null;
        return [j,lib,stat].filter(Boolean).join(' · ')||null;
      }
      const colonne=(titre,valeur)=>h('div',{class:'odic-fiche-donnee'},h('dt',{},titre),h('dd',{},valeur));
      const ct=contact&&[txt(contact.nom,160)?contact.nom:null,txt(contact.role,120)?contact.role:null].filter(Boolean).join(' · ');
      const afficherTel=tel?(telContact?contact.telephone:t.telephone):null;
      const prochain=evenement(t.prochaineRelance),dernier=evenement(t.derniereInteraction);
      const elements=[
        colonne('Contact',ct||afficherTel||'Non renseigné'),
        prochain?colonne('Prochaine action',prochain):colonne('Prochaine étape',txt(t.etape,100)?t.etape:'Non renseignée'),
        dernier?colonne('Dernier échange',dernier):null,
        ct&&afficherTel?colonne('Téléphone',afficherTel):null,
        prochain&&txt(t.etape,100)?colonne('Étape commerciale',t.etape):null,
        txt(t.fournisseur,120)?colonne('Fournisseur',t.fournisseur):null,
        txt(t.systemePeinture,140)?colonne('Système peinture',t.systemePeinture):null
      ];
      const visites=Array.isArray(t.visites)?t.visites.slice(0,12).map(evenement).filter(Boolean):[];
      const actions=Array.isArray(t.actions)?t.actions.slice(0,12).map(evenement).filter(Boolean):[];
      const opportunites=Array.isArray(t.opportunites)?t.opportunites.slice(0,12).map(x=>{
        if(!x||typeof x!=='object'||!txt(x.libelle,260))return null;
        return x.libelle+(txt(x.etape,100)?' · '+x.etape:'');
      }).filter(Boolean):[];
      const partielles=t.lectures&&['contacts','visites','actions','opportunites'].some(k=>t.lectures[k]==='indisponible');
      const historique=visites.length||actions.length||opportunites.length?h('details',{class:'odic-fiche-historique'},
        h('summary',{},'Historique terrain'),
        visites.length?h('h3',{},'Visites'):null,visites.length?h('ul',{},...visites.map(x=>h('li',{},x))):null,
        actions.length?h('h3',{},'Actions et relances'):null,actions.length?h('ul',{},...actions.map(x=>h('li',{},x))):null,
        opportunites.length?h('h3',{},'Opportunités'):null,opportunites.length?h('ul',{},...opportunites.map(x=>h('li',{},x))):null):null;
      donnees.replaceChildren(h('article',{class:'carte odic-fiche-detail'},hero,galerie,
        h('div',{class:'odic-fiche-contenu'},
          adresse?h('p',{class:'odic-fiche-adresse'},adresse):null,
          appeler||waze||commande?h('div',{class:'odic-fiche-actions'},appeler,waze,commande?h('button',{class:'odic-fiche-control',type:'button',onclick:()=>commande(id,nom)},'Nouvelle commande'):null):null,
          principal?h('dl',{class:'odic-fiche-infos'},...elements):null,historique,
          partielles?h('p',{class:'odic-fiche-legende'},'Certaines données terrain sont temporairement indisponibles.'):null,
          f.photos.length<f.total?h('p',{class:'odic-fiche-legende'},'Certaines pièces jointes ne sont pas affichables.'):null)));
      zone.scrollIntoView({block:'start',behavior:'instant'});
      if(f.photos.length)choix(0);
    }
    async function image(id,att,num,zoneImage,resultat,annonce){
      if(id!==courant||!ID.test(id)||!ATT.test(att)||!visible())return;
      effacerImage();zoneImage.replaceChildren();annonce.textContent='Chargement de la photo…';
      const r=await lire(BASE+'/'+id+'/photo/'+att,'image');
      if(!r||id!==courant||!zoneImage.isConnected)return;
      if(r.erreur||!r.blob){resultat(false);return;}
      url=URL.createObjectURL(r.blob);
      const photo=h('img',{src:url,alt:'Photo terrain '+num});
      photo.addEventListener('error',()=>{if(photo.isConnected){effacerImage();zoneImage.replaceChildren();resultat(false);}});
      zoneImage.replaceChildren(photo);resultat(true);
    }
    if(principal&&visible())lister();
  }
  racine.ODICOLOR_FICHES_AIRTABLE={ouvrir};
})(window);
