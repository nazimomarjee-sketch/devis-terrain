'use strict';
/* Généré par scripts/build-pwa.cjs : une page utilise des ressources immuables. */
(() => {
  const release=__ODICOLOR_RELEASE__,assets=__ODICOLOR_ASSETS__;
  const terrainEnLigne=location.pathname==='/bureau/terrain/';
  const failed=[];
  addEventListener('error',event=>{
    const target=event.target;
    if(target && ((target.tagName==='SCRIPT' && target.integrity) || (target.tagName==='LINK' && target.rel==='stylesheet')))failed.push(target.src||target.href);
  },true);
  const ready=new Promise((resolve,reject)=>{
    addEventListener('load',()=>{
      if(failed.length){const message='Chargement incomplet : aucune ouverture du stockage. Reconnecte puis rouvre l’application.';const status=document.getElementById('etat');if(status)status.textContent=message;reject(new Error(message));}
      else resolve();
    },{once:true});
  });
  // Le gestionnaire de démarrage attend cette promesse avant toute migration.
  ready.catch(()=>{});
  const assetNormal=name=>{if(!assets[name])throw new Error('Ressource de cette version absente : '+name);return assets[name];};
  const asset=name=>terrainEnLigne?'/bureau/terrain/'+assetNormal(name).replace('?odicolor=','?v='):assetNormal(name);
  window.ODICOLOR_PWA={release,ready,asset,terrainEnLigne,voixFR:__ODICOLOR_VOIX_FR__,integrity:name=>'sha256-'+btoa(String.fromCharCode(...new URL(assetNormal(name),location.href).searchParams.get('odicolor').match(/../g).map(h=>parseInt(h,16))))};
  if(!terrainEnLigne && 'serviceWorker' in navigator)ready.then(async()=>{
    const reg=await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'});
    const surveilles=new WeakSet(), annonces=new WeakSet();
    function attendre(){
      const w=reg.waiting;
      // Une première installation n’est pas une mise à jour.
      if(!w||!reg.active||annonces.has(w))return;
      annonces.add(w);
      let canal;
      const annoncer=version=>{
        canal?.port1.close();
        if(reg.waiting===w && reg.active)
          dispatchEvent(new CustomEvent('odicolor-update-ready',{detail:{version}}));
      };
      try {
        canal=new MessageChannel();
        const delai=setTimeout(()=>annoncer(null),650);
        canal.port1.onmessage=({data})=>{
          clearTimeout(delai);
          annoncer(typeof data==='string'&&/^[a-f0-9]{12}$/.test(data)?data:null);
        };
        try { w.postMessage('ODICOLOR_UPDATE_RELEASE_V1',[canal.port2]); }
        catch(_){clearTimeout(delai);annoncer(null);}
      }catch(_){annoncer(null);}
    }
    function surveiller(){
      const w=reg.installing;
      if(w&&!surveilles.has(w)){
        surveilles.add(w);
        w.addEventListener('statechange',()=>{if(w.state==='installed')attendre();});
      }
      attendre();
    }
    reg.addEventListener('updatefound',surveiller);
    // register() peut rendre un worker déjà en cours d’installation.
    surveiller();
    let dernier=0,verification=null;
    function verifierMiseAJour(){
      surveiller();
      const maintenant=Date.now();
      if(document.hidden||!navigator.onLine||reg.waiting||reg.installing||verification||maintenant-dernier<45000)return;
      dernier=maintenant;
      verification=reg.update().catch(()=>{}).finally(()=>{verification=null;surveiller();});
    }
    document.addEventListener('visibilitychange',verifierMiseAJour);
    addEventListener('online',verifierMiseAJour);
    addEventListener('pageshow',verifierMiseAJour);
    verifierMiseAJour();
  }).catch(error=>{console.warn('Copie hors ligne non prête',error.message)});
})();
