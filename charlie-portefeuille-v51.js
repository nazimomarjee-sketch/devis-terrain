'use strict';
// Deux agrégats maximum, stockés nulle part : la page et la conversation les affichent uniquement en ligne.
(function(racine) {
  const CHEMIN='/api/charlie/portefeuille';
  const annee=n=>Number.isInteger(n)&&n>=2000&&n<=2099;
  const montant=n=>Number.isSafeInteger(n)&&Math.abs(n)<=10000000000;
  const euros=n=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n/100);
  const SOURCE='Lot agrégé Airtable « Imports EBP » · à contrôler';
  function normaliser(p) {
    if(!p||p.source!=='airtable_import_ebp'||p.nature!=='portefeuille_non_factures'||p.controle!=='a_controler'||
      !annee(p.depuis)||!annee(p.anneeFichier)||p.depuis>p.anneeFichier||p.arreteConnu!==false||p.decembreProvisoire!==true||
      !montant(p.totalCentimes)||p.totalCentimes<0||(p.decembreCentimes!==null&&!montant(p.decembreCentimes)))return null;
    return {depuis:p.depuis,anneeFichier:p.anneeFichier,totalCentimes:p.totalCentimes,decembreCentimes:p.decembreCentimes};
  }
  async function lire(fetchImpl=globalThis.fetch,annulation) {
    try {
      const delai=AbortSignal.timeout(15500);
      const signal=annulation?AbortSignal.any([annulation,delai]):delai;
      const r=await fetchImpl(CHEMIN,{method:'GET',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',
        signal,headers:{Accept:'application/json'}});
      if(!r.ok||!r.body||!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||''))return null;
      const l=r.body.getReader(), d=new TextDecoder('utf-8',{fatal:true});
      let taille=0,txt='';
      for(;;){
        const {value,done}=await l.read();if(done)break;
        taille+=value.length;
        if(taille>2048){l.cancel().catch(()=>{});return null;}
        txt+=d.decode(value,{stream:true});
      }
      return normaliser(JSON.parse(txt+d.decode()));
    }catch(_){return null;}
  }
  function afficher(p,{decembreSeul=false,anneeDemandee=null}={}) {
    const prudence='Ce relevé est à contrôler. Ce n’est pas du chiffre d’affaires facturé vérifié à partir des factures et avoirs EBP.';
    const scope='Périmètre annoncé : depuis '+p.depuis+'. Le fichier fourni ne montre que '+p.anneeFichier+' ; date d’arrêté inconnue.';
    if(anneeDemandee!==null&&anneeDemandee!==p.anneeFichier){
      return ['Je ne peux pas donner de montant pour '+anneeDemandee+' avec ce fichier.',scope,prudence];
    }
    const mois=p.decembreCentimes===null?'Aucun montant n’est disponible dans le lot agrégé.':' '+euros(p.decembreCentimes)+' HT.';
    const dec='Décembre '+p.anneeFichier+' (provisoire) : '+mois.trim();
    const total='Total HT du fichier '+p.anneeFichier+' : '+euros(p.totalCentimes)+'.';
    return [...(decembreSeul?[]:[total]),scope,dec,prudence];
  }
  const api={lire,normaliser,afficher,SOURCE};
  if(typeof module==='object'&&module.exports)module.exports=api;else racine.CharliePortefeuille=api;
})(typeof window!=='undefined'?window:globalThis);
