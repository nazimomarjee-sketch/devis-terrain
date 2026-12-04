'use strict';
// Calcul local. Le tarif authentifié est facultatif, gardé uniquement en mémoire.
(function(racine){
  const CLE='offreCarsystemTarifV1', MAXQ=100000, JOUR=86400000, REVALIDER=30;
  const objet=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  function exact(x,keys){return objet(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
  const str=(s,max)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s);
  function jour(s){
    if(typeof s!=='string'||!/^20\d\d-\d\d-\d\d$/.test(s))return false;
    const n=Date.parse(s+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s;
  }
  const ref=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,59}$/.test(s)&&s.trim()===s;
  const canon=s=>s.toUpperCase();
  const canonDistant=s=>canon(s).replace(/^CAR (?=[0-9]+$)/,'CAR');
  const entier=(n,max)=>Number.isSafeInteger(n)&&n>=1&&n<=max;
  function verifier(o, distant=false){
    if(!exact(o,['version','marque','nature','devise','source','articles'])||o.version!==1||o.marque!=='Carsystem'||
       o.nature!=='tarif_vente_ht'||o.devise!=='EUR'||!str(o.source?.libelle,140)||
       !Array.isArray(o.articles)||!o.articles.length||o.articles.length>15000)return null;
    if(distant){
      if(!exact(o.source,['libelle','confirmeLe'])||!jour(o.source.confirmeLe))return null;
    }else if(!exact(o.source,['libelle','dateDocument','valideDu','valideAu'])||
       !['dateDocument','valideDu','valideAu'].every(k=>jour(o.source[k]))||
       o.source.valideAu<o.source.valideDu||o.source.dateDocument>o.source.valideAu)return null;
    const index=new Map(), cle=distant?canonDistant:canon;
    for(const a of o.articles){
      if(!exact(a,['reference','designation','unite','paliers'])||!ref(a.reference)||!str(a.designation,200)||!str(a.unite,80)||
          !Array.isArray(a.paliers)||!a.paliers.length||a.paliers.length>30)return null;
      const k=cle(a.reference), groupe=index.get(k)||[];
      if(groupe.length&&(!distant||groupe.length>=12||groupe.some(x=>canon(x.unite)===canon(a.unite))))return null;
      let precedent=0;
      for(const p of a.paliers){
        if(!exact(p,['quantiteMin','puHtCentimes'])||!entier(p.quantiteMin,MAXQ)||!entier(p.puHtCentimes,100000000)||
            p.quantiteMin<=precedent)return null;
        precedent=p.quantiteMin;
      }
      groupe.push(a);index.set(k,groupe);
    }
    return {source:o.source,index,distant,cle};
  }
  const enVigueur=(tarif,date)=>tarif&&jour(date)&&(tarif.distant?date>=tarif.source.confirmeLe&&
    Date.parse(date)-Date.parse(tarif.source.confirmeLe)<REVALIDER*JOUR:
    date>=tarif.source.dateDocument&&date>=tarif.source.valideDu&&date<=tarif.source.valideAu);
  function calculer(tarif,reference,quantite,date,unite){
    if(!enVigueur(tarif,date))return {etat:'tarif_indisponible'};
    if(!ref(reference))return {etat:'reference_absente'};
    if(!entier(quantite,MAXQ))return {etat:'quantite_invalide'};
    const groupe=tarif.index.get(tarif.cle(reference));
    if(!groupe)return {etat:'reference_absente'};
    if(groupe.length>1&&!groupe.some(a=>a.unite===unite))return {etat:'unite_a_choisir',unites:groupe.map(a=>a.unite)};
    const a=groupe.length===1?groupe[0]:groupe.find(x=>x.unite===unite);
    const palier=a.paliers.findLast(p=>p.quantiteMin<=quantite);
    if(!palier)return {etat:'palier_absent'};
    return {etat:'ok',reference:a.reference,designation:a.designation,unite:a.unite,quantite,
      quantiteMin:palier.quantiteMin,puHtCentimes:palier.puHtCentimes,totalHtCentimes:palier.puHtCentimes*quantite};
  }
  function panneau({h,lire,ecrire,date}){
    const details=h('details',{class:'carte'},h('summary',{},'Offre Carsystem par quantité'));
    const refInput=h('input',{type:'search',autocomplete:'off',maxlength:60,'aria-label':'Référence Carsystem exacte',placeholder:'Saisir une référence exacte'});
    const qte=h('input',{type:'number',inputmode:'numeric',min:1,max:MAXQ,step:1,value:1,'aria-label':'Quantité Carsystem'});
    const unite=h('select',{'aria-label':'Unité tarifaire Carsystem',hidden:true});
    const obtention=h('p',{role:'status'}), suggestions=h('div');
    const sortie=h('p',{role:'status','aria-live':'polite'});
    const op=h('div');
    const bouton=(t,onclick)=>h('button',{class:'btn sec',type:'button',onclick},t);
    const monnaie=n=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n/100);
    let tarif=null,distant=null,num=0,occurrence=0,ctl=null,fin,ageTimer;
    let referenceChoisie='';
    const charge=bouton('Charger le tarif Laurent',charger);
    const actifDistant=()=>details.isConnected&&details.open&&!document.hidden&&navigator.onLine&&
      (location.hash||'').split('?')[0]==='#/catalogue';
    const options=(signal)=>({cache:'no-store',credentials:'same-origin',mode:'same-origin',redirect:'error',signal,
      headers:{Accept:'application/json'}});
    async function lireJson(r,max){
      if(!r.ok||!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')||''))throw Error();
      const raw=await r.text();
      if(raw.length>max)throw Error();
      return JSON.parse(raw);
    }
    function vider(message=''){
      ++occurrence;ctl?.abort();ctl=null;clearTimeout(fin);clearInterval(ageTimer);charge.disabled=false;
      if(distant){distant=null;refInput.value='';qte.value='1';}
      obtention.textContent=message;rendu();
    }
    async function charger(){
      if(!actifDistant()||charge.disabled)return;
      vider('Vérification de la connexion propriétaire…');
      const n=occurrence, depart=Date.now();
      ctl=new AbortController();charge.disabled=true;
      const signal=AbortSignal.any([ctl.signal,AbortSignal.timeout(20000)]);
      try{
        const session=await lireJson(await fetch('/auth/airtable/session',options(signal)),6000);
        const secondes=session.secondesRestantes;
        if(session.active!==true||session.disponible!==true||!Number.isInteger(secondes)||secondes<2||secondes>2700)throw Error();
        const limite=depart+(secondes-1)*1000;
        if(n!==occurrence||!actifDistant())return;
        if(limite<=Date.now())throw Error();
        const d=await lireJson(await fetch('/api/carsystem/tarif',options(signal)),4*1024*1024);
        if(n!==occurrence||!actifDistant())return;
        const t=verifier(d,true);
        if(!enVigueur(t,date())||limite<=Date.now())throw Error();
        distant=t;refInput.value='';qte.value='1';obtention.textContent='Tarif privé chargé pour cet écran uniquement.';
        fin=setTimeout(()=>vider('Session propriétaire expirée.'),limite-Date.now());
        ageTimer=setInterval(()=>{if(!enVigueur(distant,date()))vider('Tarif Laurent à faire revalider.');},1000);
        rendu();
      }catch{if(n===occurrence&&actifDistant())vider('Tarif Laurent indisponible. Vérifie la connexion propriétaire.');}
      finally{if(n===occurrence){ctl=null;charge.disabled=false;}}
    }
    const quitter=()=>vider();
    addEventListener('pagehide',quitter);addEventListener('offline',quitter);
    addEventListener('hashchange',navigation);document.addEventListener('visibilitychange',visibilite);
    function navigation(){
      if(!details.isConnected||!actifDistant()){
        vider();
        if(!details.isConnected||(location.hash||'').split('?')[0]!=='#/catalogue'){
          removeEventListener('pagehide',quitter);removeEventListener('offline',quitter);
          removeEventListener('hashchange',navigation);document.removeEventListener('visibilitychange',visibilite);
        }
      }
    }
    function visibilite(){if(document.hidden)vider();}

    function afficher(){
      const choix=distant||tarif, texteRef=refInput.value.trim();
      const actif=enVigueur(choix,date());
      refInput.disabled=qte.disabled=!actif;
      const cle=actif&&ref(texteRef)?choix.cle(texteRef):'';
      const candidats=cle?choix.index.get(cle)||[]:[];
      const mots=texteRef.toLocaleLowerCase('fr').split(/ +/).filter(Boolean).slice(0,5);
      const cherche=distant&&actif&&!candidats.length?[...distant.index.values()].map(g=>g[0]).filter(a=>
        mots.every(m=>(a.reference+' '+a.designation).toLocaleLowerCase('fr').includes(m))).slice(0,8):[];
      suggestions.replaceChildren(...cherche.map(a=>bouton(a.reference+' · '+a.designation,()=>{
        refInput.value=a.reference;afficher();
      })));
      unite.hidden=candidats.length<=1;
      if(referenceChoisie!==cle||unite.options.length!==candidats.length+1){
        referenceChoisie=cle;
        unite.replaceChildren(h('option',{value:''},'Choisir l’unité'),
          ...candidats.map(x=>h('option',{value:x.unite},x.unite)));
      }
      if(!actif){sortie.textContent=tarif?'Tarif de vente hors période. Aucun prix calculé.':'Aucun tarif de vente HT validé et chargé sur ce téléphone. Aucun prix calculé.';return;}
      if(!refInput.value.trim()){sortie.textContent='Saisis la référence de vente exacte.';return;}
      const r=calculer(choix,texteRef,/^[1-9]\d*$/.test(qte.value)?Number(qte.value):NaN,date(),unite.value);
      const msg={reference_absente:'Référence exacte absente du tarif.',quantite_invalide:'Saisis une quantité entière valide.',
        unite_a_choisir:'Choisis l’unité exacte du tarif, sans conversion.',
        palier_absent:'Quantité inférieure au premier palier. Aucun prix calculé.'};
      sortie.replaceChildren(...(r.etat==='ok'?[h('strong',{},r.designation+' · '+r.reference),h('br'),
        'Conditionnement : '+r.unite+' · palier à partir de '+r.quantiteMin,h('br'),
        monnaie(r.puHtCentimes)+' HT par unité · '+monnaie(r.totalHtCentimes)+' HT pour '+r.quantite]
        :[msg[r.etat]||'Aucun prix calculé.']));
    }
    refInput.addEventListener('input',afficher);qte.addEventListener('input',afficher);unite.addEventListener('change',afficher);
    const fichier=h('input',{type:'file',accept:'.json,application/json','aria-label':'Importer un tarif de vente Carsystem vérifié'});
    const provenance=h('p',{class:'mut'});
    const rendu=()=>{provenance.textContent=distant?'Source : '+distant.source.libelle+' (tarif HT confirmé le '+distant.source.confirmeLe+
      ' · à revalider après 30 jours dans ODICOLOR, sans date de fin fournisseur connue).':tarif?'Source : '+tarif.source.libelle+' (document du '+tarif.source.dateDocument+
      ', valable du '+tarif.source.valideDu+' au '+tarif.source.valideAu+').':'';
      afficher();};
    fichier.addEventListener('change',async()=>{
      const f=fichier.files[0],ticket=++num;op.replaceChildren();
      if(!f)return;
      try{
        if(f.size>4*1024*1024)throw Error();
        const doc=JSON.parse(await f.text()), t=verifier(doc);
        if(ticket!==num||!details.isConnected)return;
        if(!enVigueur(t,date()))throw Error();
        op.replaceChildren(h('p',{},t.index.size+' référence(s) · '+t.source.libelle+' · document du '+t.source.dateDocument+
          '. Confirme seulement s’il s’agit du tarif de vente HT, jamais des coûts d’achat ou du seul catalogue produits.'),
          bouton('Confirmer le tarif de vente HT',async()=>{
            if(ticket!==num||!details.isConnected)return;
            ++num;op.replaceChildren();
            try{await ecrire(CLE,doc);tarif=verifier(doc);vider();}catch{op.textContent='Import local impossible. Tarif précédent conservé.';}
          }));
      }catch{if(ticket===num)op.textContent='Fichier refusé : tarif de vente HT actuel, daté, valide et sans doublon requis.';}
    });
    details.append(h('p',{class:'mut'},'Tarif de vente HT uniquement. Le calcul ne crée pas de devis EBP et n’envoie rien.'),
      charge,obtention,provenance,refInput,suggestions,unite,qte,sortie,h('details',{},h('summary',{},'Importer un tarif de vente validé'),fichier,op));
    rendu();lire(CLE).then(o=>{if(!num&&details.isConnected){tarif=verifier(o);rendu();}}).catch(()=>{});
    details.addEventListener('toggle',()=>{if(!details.open)vider();else{afficher();if(!distant&&actifDistant())charger();}});
    return details;
  }
  const m={CLE,verifier,calculer,enVigueur,panneau};
  if(typeof module==='object'&&module.exports)module.exports=m;else racine.ODICOLOR_OFFRE_CARSYSTEM=m;
})(typeof window==='object'?window:globalThis);
