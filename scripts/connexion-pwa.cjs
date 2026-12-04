'use strict';
// Chemin Bureau exclu de la navigation du vieux service worker. Page sans données métier.
function pageConnexion(nonce) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Accès propriétaire ODICOLOR</title>
<style nonce="${nonce}">body{font:1.13rem system-ui;max-width:34rem;margin:10vh auto;padding:16px;background:#1a181b;color:#fff}button{font:inherit;min-height:56px;padding:.6em 1em;color:#fff;background:#a71925;border:0;border-radius:12px}a{color:#fff}</style></head>
<body><main><h1>Accès propriétaire ODICOLOR</h1><p id="etat" role="status">Une seule connexion Airtable, réservée au propriétaire.</p>
<button type="button" id="suite">Continuer vers Airtable</button><noscript><p>JavaScript est nécessaire pour vérifier que l’application est à jour.</p></noscript>
<p><a href="/#/charlie">Retour à l’application</a></p></main>
<script nonce="${nonce}">(() => {
  const b=document.getElementById('suite'), etat=document.getElementById('etat');
  const sw=navigator.serviceWorker;
  function compatible(worker){
    if(!worker)return Promise.resolve(true);
    return new Promise(ok=>{
      const c=new MessageChannel(), t=setTimeout(()=>{c.port1.close();ok(false);},800);
      c.port1.onmessage=e=>{clearTimeout(t);c.port1.close();ok(e.data==='ODICOLOR_AUTH_V1');};
      try{worker.postMessage('ODICOLOR_AUTH_V1',[c.port2]);}catch(_){clearTimeout(t);c.port1.close();ok(false);}
    });
  }
  b.onclick=async()=>{
    b.disabled=true;etat.textContent='Vérification de la version…';
    if(await compatible(sw?.controller)){location.replace('/auth/airtable/login');return;}
    etat.textContent='Mise à jour nécessaire. Enregistre tes saisies et ferme toutes les fenêtres ODICOLOR, puis rouvre ce lien.';
    try{const r=await sw?.getRegistration('/');if(r)await r.update();}catch(_){}
    b.disabled=false;
  };
})();</script></body></html>`;
}
module.exports={pageConnexion};
