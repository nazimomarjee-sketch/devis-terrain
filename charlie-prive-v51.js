'use strict';
// Lecture en ligne seulement : ces réponses ne passent ni par le stockage ni par le cache.
(function (racine) {
  function panneau({ h, actif, aujourdhui, effacerDialogue }) {
    const LOGIN='/bureau/connexion', SESSION='/auth/airtable/session', LOGOUT='/auth/airtable/logout';
    const options={cache:'no-store',credentials:'same-origin',mode:'same-origin',redirect:'error'};
    let fournisseur='', verrouLocal=false;
    let generation=0, controller=new AbortController(), limite=0, minuteur, configure=false, attend=false, sortieEnCours=false;
    const texte=h('p',{class:'mut',role:'status'},'Vérifie la connexion propriétaire pour consulter Airtable.');
    const portefeuille=h('div',{class:'charlie-prive-portefeuille','aria-live':'polite'});
    const feuille=h('div',{class:'charlie-prive-feuille','aria-live':'polite'});
    const date=h('input',{type:'date','aria-label':'Date de la feuille de Laurent',value:aujourdhui()});
    const connexion=h('a',{href:LOGIN,class:'btn charlie-dialogue-b',hidden:true},'Se connecter à Airtable');
    const actualiser=h('button',{type:'button',class:'btn sec charlie-dialogue-b',onclick:()=>{verrouLocal=false;confirmerSortie.hidden=true;return verifier();}},'Vérifier la connexion');
    const deconnexion=h('button',{type:'button',class:'btn sec charlie-dialogue-b',onclick:sortir,hidden:true},'Se déconnecter');
    const confirmerSortie=h('details',{hidden:true},h('summary',{},'Fermer aussi ma session Cloudflare'),
      h('p',{},'Cela déconnecte aussi les autres applications protégées par Cloudflare Access.'),
      h('a',{href:'/cdn-cgi/access/logout',class:'btn charlie-dialogue-b'},'Confirmer la déconnexion Cloudflare'));
    const consulter=h('button',{type:'button',class:'btn sec charlie-dialogue-b',onclick:lireFeuille},'Lire la feuille de Laurent');
    const voirPortefeuille=h('button',{type:'button',class:'btn sec charlie-dialogue-b',onclick:lirePortefeuille},'Lire le CA du portefeuille');
    const outils=h('div',{class:'charlie-dialogue-actions',hidden:true},voirPortefeuille,date,consulter);
    const zone=h('details',{class:'carte charlie-prive'},h('summary',{},'Connexion propriétaire et feuille de Laurent'),
      texte,h('div',{class:'charlie-dialogue-actions'},connexion,actualiser,deconnexion),confirmerSortie,outils,portefeuille,feuille);
    zone.addEventListener('toggle',()=>{if(zone.open&&actif()&&!attend&&!permis())verifier();});
    function permis() {return !sortieEnCours&&!verrouLocal&&actif()&&navigator.onLine&&limite>Date.now();}
    function afficher(msg) {
      const visible=permis();
      texte.textContent=msg || (visible ? 'Connexion propriétaire vérifiée. La feuille est en lecture seule et n’est pas enregistrée.' :
        configure ? 'Connexion propriétaire nécessaire.' : 'Connexion propriétaire non disponible.');
      connexion.hidden=sortieEnCours||!navigator.onLine||visible||verrouLocal;
      connexion.textContent=fournisseur==='airtable'?'Se connecter à Airtable':'Ouvrir la connexion propriétaire';
      deconnexion.textContent=fournisseur==='cloudflare'?'Fermer les données privées':'Se déconnecter';
      deconnexion.hidden=!visible;
      outils.hidden=!visible;
      actualiser.disabled=attend||sortieEnCours;
    }
    function couper(msg) {
      ++generation;
      controller.abort();controller=new AbortController();
      clearTimeout(minuteur);limite=0;attend=false;
      feuille.replaceChildren();portefeuille.replaceChildren();
      effacerDialogue();afficher(msg);
    }
    async function verifier(signal) {
      if(sortieEnCours||verrouLocal)return false;
      if(!actif()||!navigator.onLine){couper('Hors connexion : les données privées ne sont pas affichées.');return false;}
      const g=generation, depart=Date.now();
      attend=true;afficher('Vérification de la connexion propriétaire…');
      try {
        const s=AbortSignal.any([controller.signal,AbortSignal.timeout(6000),...(signal?[signal]:[])]);
        const r=await fetch(SESSION,{...options,signal:s,headers:{Accept:'application/json'}});
        if(g!==generation||!actif()||s.aborted)return false;
        if(!r.ok||!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||'')){
          configure=false;couper('Connexion propriétaire indisponible sur cette version.');return false;
        }
        const info=await r.json();
        if(g!==generation||!actif()||s.aborted)return false;
        configure=info.disponible===true;
        fournisseur=info.fournisseur==='cloudflare'?'cloudflare':'airtable';
        if(!configure||info.active!==true||!Number.isInteger(info.secondesRestantes)||info.secondesRestantes<2||info.secondesRestantes>2700){
          couper(configure?'Connecte-toi avec le compte du propriétaire.':'Connexion propriétaire non configurée.');return false;
        }
        // Garder une marge pour le transport et l'arrondi du serveur.
        limite=Math.min(limite||Infinity,depart+(info.secondesRestantes-1)*1000);
        if(!permis()){couper('Session propriétaire expirée.');return false;}
        clearTimeout(minuteur);minuteur=setTimeout(()=>couper('Session propriétaire expirée.'),limite-Date.now());
        attend=false;afficher();return true;
      } catch (_) {
        if(g===generation&&!signal?.aborted)couper('Vérification impossible. Les données privées restent fermées.');
        return false;
      } finally {
        if(g===generation&&attend){attend=false;afficher();}
      }
    }
    async function lancer(travail,signal) {
      if(!(await verifier(signal))||signal?.aborted)return null;
      const g=generation, annulation=AbortSignal.any([controller.signal,...(signal?[signal]:[])]);
      const rep=await travail(annulation);
      if(!rep&&g===generation&&!annulation.aborted){couper('Lecture Airtable interrompue ; les données privées sont masquées.');return null;}
      return g===generation&&!annulation.aborted&&permis()?rep:null;
    }
    async function lirePortefeuille() {
      if(voirPortefeuille.disabled||!racine.CharliePortefeuille)return;
      portefeuille.replaceChildren();voirPortefeuille.disabled=true;
      try{
        const r=await lancer(signal=>racine.CharliePortefeuille.lire(fetch,signal));
        if(!r||!permis())return;
        portefeuille.append(h('h3',{},'Portefeuille ODICOLOR'),
          ...racine.CharliePortefeuille.afficher(r).map(l=>h('p',{},l)),
          h('small',{class:'mut'},racine.CharliePortefeuille.SOURCE));
      }finally{voirPortefeuille.disabled=false;}
    }
    async function lireFeuille() {
      if(consulter.disabled)return;
      feuille.replaceChildren();consulter.disabled=true;
      try {
        const res=await lancer(signal=>CharlieLaurent.lire(date.value,fetch,signal));
        if(!res||!permis())return;
        if(res.etat==='acces_refuse'){couper('Session propriétaire expirée ou accès refusé.');return;}
        if(res.etat!=='ok') {
          feuille.append(h('p',{},({absente:'Pas de feuille pour cette date.',conflit:'Plusieurs feuilles en conflit ; aucune n’est affichée.'})[res.etat]||'Feuille momentanément indisponible.'));
          return;
        }
        const f=res.feuille;
        feuille.append(h('p',{},'Feuille de Laurent · '+f.date+(f.zone?' · '+f.zone:'')+' · passages prévus, non confirmés.'),
          h('ol',{},f.garages.map(n=>h('li',{},n,Object.hasOwn(f.heures,n)?' · '+f.heures[n]:''))));
        for(const a of f.alertes)feuille.append(h('p',{class:'mut'},a));
      } finally {consulter.disabled=false;}
    }
    async function sortir() {
      if(sortieEnCours)return;
      if(fournisseur==='cloudflare'){
        verrouLocal=true;couper('Données privées fermées sur cet écran.');confirmerSortie.open=false;confirmerSortie.hidden=false;return;
      }
      sortieEnCours=true;couper('Déconnexion en cours…');
      try {
        const r=await fetch(LOGOUT,{...options,method:'POST',signal:AbortSignal.timeout(6000)});
        if(r.status!==204)throw Error();
        sortieEnCours=false;couper('Déconnecté. Tes tournées locales restent sur ce téléphone.');
      } catch (_) {
        sortieEnCours=false;couper('Déconnexion serveur non confirmée. Les données privées sont masquées ; vérifie la connexion pour réessayer.');
      }
    }
    return {zone,couper,lancer};
  }
  racine.CharliePrive={panneau};
})(window);
