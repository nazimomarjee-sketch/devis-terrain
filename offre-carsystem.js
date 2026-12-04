'use strict';
// Calcul local, aucun accès réseau. Le catalogue produit et le prix d'achat ne sont pas des tarifs de vente.
(function(racine){
  const CLE='offreCarsystemTarifV1', MAXQ=100000;
  const objet=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  function exact(x,keys){return objet(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
  const str=(s,max)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s);
  function jour(s){
    if(typeof s!=='string'||!/^20\d\d-\d\d-\d\d$/.test(s))return false;
    const n=Date.parse(s+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s;
  }
  const ref=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,59}$/.test(s)&&s.trim()===s;
  const canon=s=>s.toUpperCase();
  const entier=(n,max)=>Number.isSafeInteger(n)&&n>=1&&n<=max;
  function verifier(o){
    if(!exact(o,['version','marque','nature','devise','source','articles'])||o.version!==1||o.marque!=='Carsystem'||
       o.nature!=='tarif_vente_ht'||o.devise!=='EUR'||!exact(o.source,['libelle','dateDocument','valideDu','valideAu'])||
       !str(o.source.libelle,140)||!['dateDocument','valideDu','valideAu'].every(k=>jour(o.source[k]))||
       o.source.valideAu<o.source.valideDu||o.source.dateDocument>o.source.valideAu||
       !Array.isArray(o.articles)||!o.articles.length||o.articles.length>15000)return null;
    const index=new Map();
    for(const a of o.articles){
      if(!exact(a,['reference','designation','unite','paliers'])||!ref(a.reference)||!str(a.designation,200)||!str(a.unite,80)||
          !Array.isArray(a.paliers)||!a.paliers.length||a.paliers.length>30||index.has(canon(a.reference)))return null;
      let precedent=0;
      for(const p of a.paliers){
        if(!exact(p,['quantiteMin','puHtCentimes'])||!entier(p.quantiteMin,MAXQ)||!entier(p.puHtCentimes,100000000)||
            p.quantiteMin<=precedent)return null;
        precedent=p.quantiteMin;
      }
      index.set(canon(a.reference),a);
    }
    return {source:o.source,index};
  }
  const enVigueur=(tarif,date)=>tarif&&jour(date)&&date>=tarif.source.dateDocument&&
    date>=tarif.source.valideDu&&date<=tarif.source.valideAu;
  function calculer(tarif,reference,quantite,date){
    if(!enVigueur(tarif,date))return {etat:'tarif_indisponible'};
    if(!ref(reference))return {etat:'reference_absente'};
    if(!entier(quantite,MAXQ))return {etat:'quantite_invalide'};
    const a=tarif.index.get(canon(reference));
    if(!a)return {etat:'reference_absente'};
    const palier=a.paliers.findLast(p=>p.quantiteMin<=quantite);
    if(!palier)return {etat:'palier_absent'};
    return {etat:'ok',reference:a.reference,designation:a.designation,unite:a.unite,quantite,
      quantiteMin:palier.quantiteMin,puHtCentimes:palier.puHtCentimes,totalHtCentimes:palier.puHtCentimes*quantite};
  }
  function panneau({h,lire,ecrire,date}){
    const details=h('details',{class:'carte'},h('summary',{},'Offre Carsystem par quantité'));
    const refInput=h('input',{type:'search',autocomplete:'off',maxlength:60,'aria-label':'Référence Carsystem exacte',placeholder:'Saisir une référence exacte'});
    const qte=h('input',{type:'number',inputmode:'numeric',min:1,max:MAXQ,step:1,value:1,'aria-label':'Quantité Carsystem'});
    const sortie=h('p',{role:'status','aria-live':'polite'});
    const op=h('div');
    const bouton=(t,onclick)=>h('button',{class:'btn sec',type:'button',onclick},t);
    const monnaie=n=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n/100);
    let tarif=null,num=0;
    function afficher(){
      const actif=enVigueur(tarif,date());
      refInput.disabled=qte.disabled=!actif;
      if(!actif){sortie.textContent=tarif?'Tarif de vente hors période. Aucun prix calculé.':'Aucun tarif de vente HT validé et chargé sur ce téléphone. Aucun prix calculé.';return;}
      if(!refInput.value.trim()){sortie.textContent='Saisis la référence de vente exacte.';return;}
      const r=calculer(tarif,refInput.value.trim(),/^[1-9]\d*$/.test(qte.value)?Number(qte.value):NaN,date());
      const msg={reference_absente:'Référence exacte absente du tarif.',quantite_invalide:'Saisis une quantité entière valide.',
        palier_absent:'Quantité inférieure au premier palier. Aucun prix calculé.'};
      sortie.replaceChildren(...(r.etat==='ok'?[h('strong',{},r.designation+' · '+r.reference),h('br'),
        'Conditionnement : '+r.unite+' · palier à partir de '+r.quantiteMin,h('br'),
        monnaie(r.puHtCentimes)+' HT par unité · '+monnaie(r.totalHtCentimes)+' HT pour '+r.quantite]
        :[msg[r.etat]||'Aucun prix calculé.']));
    }
    refInput.addEventListener('input',afficher);qte.addEventListener('input',afficher);
    const fichier=h('input',{type:'file',accept:'.json,application/json','aria-label':'Importer un tarif de vente Carsystem vérifié'});
    const provenance=h('p',{class:'mut'});
    const rendu=()=>{provenance.textContent=tarif?'Source : '+tarif.source.libelle+' (document du '+tarif.source.dateDocument+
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
            try{await ecrire(CLE,doc);tarif=verifier(doc);rendu();}catch{op.textContent='Import local impossible. Tarif précédent conservé.';}
          }));
      }catch{if(ticket===num)op.textContent='Fichier refusé : tarif de vente HT actuel, daté, valide et sans doublon requis.';}
    });
    details.append(h('p',{class:'mut'},'Tarif de vente HT uniquement. Le calcul ne crée pas de devis EBP et n’envoie rien.'),
      provenance,refInput,qte,sortie,h('details',{},h('summary',{},'Importer un tarif de vente validé'),fichier,op));
    rendu();lire(CLE).then(o=>{if(!num&&details.isConnected){tarif=verifier(o);rendu();}}).catch(()=>{});
    details.addEventListener('toggle',afficher);
    return details;
  }
  const m={CLE,verifier,calculer,enVigueur,panneau};
  if(typeof module==='object'&&module.exports)module.exports=m;else racine.ODICOLOR_OFFRE_CARSYSTEM=m;
})(typeof window==='object'?window:globalThis);
