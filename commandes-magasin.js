'use strict';
(function(root) {
  const PREFIX = 'commande-magasin-v1:';
  const STATES = ['À envoyer','Transmise','Confirmée par Mohamed','En préparation','Prête','Livrée','Facturée dans EBP'];
  function short(v,max,min=1) {
    if(typeof v!=='string') throw Error('Champ obligatoire.');
    const s=v.trim();
    if(s.length<min||s.length>max||/[\u0000-\u001f\u007f]/.test(s)) throw Error('Champ incomplet ou trop long.');
    return s;
  }
  function decimal(v,dec,min,max){
    const s=String(v??'').trim().replace(',','.');
    if(!new RegExp('^\\d{1,8}(?:\\.\\d{1,'+dec+'})?$').test(s)) throw Error('Quantité, prix ou remise invalide.');
    const [ent,frac='']=s.split('.');
    const n=Number(ent)*10**dec+Number(frac.padEnd(dec,'0'));
    if(!Number.isSafeInteger(n)||n<min||n>max) throw Error('Quantité, prix ou remise hors limites.');
    return n;
  }
  function construire(v,{uuid,date,remiseMax=6000,brouillon=false}){
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uuid)||Number.isNaN(Date.parse(date))) throw Error('Numéro de commande indisponible.');
    if(!/^(?:rec[A-Za-z0-9]{14}|local:[1-9]\d*)$/.test(v.clientId)) throw Error('Sélectionne un client existant.');
    if(!['retrait','livraison'].includes(v.mode)||!Array.isArray(v.lignes)||!v.lignes.length||v.lignes.length>20) throw Error('Renseigne au moins un produit et le mode de remise.');
    if(!Number.isInteger(remiseMax)||remiseMax<0||remiseMax>10000) throw Error('Plafond de remise invalide.');
    const lignes=v.lignes.map(l=>{
      const q=decimal(l.q,3,1,1e7),pu=brouillon&&(l.pu==null||l.pu==='')?null:decimal(l.pu,2,1,1e8),remise=decimal(l.remise||'0',2,0,remiseMax);
      return {ref:short(l.ref,60),designation:short(l.designation||l.ref,120),q,pu,remise,ht:pu===null?null:Number((BigInt(q)*BigInt(pu)*BigInt(10000-remise)+5000000n)/10000000n)};
    });
    const adresseLivraison=v.mode==='livraison'?short(v.adresseLivraison,180):'';
    const dateLivraison=v.mode==='livraison'?short(v.dateLivraison,10):'';
    if(dateLivraison&&(!/^\d{4}-\d{2}-\d{2}$/.test(dateLivraison)||Number.isNaN(Date.parse(dateLivraison))||new Date(dateLivraison).toISOString().slice(0,10)!==dateLivraison)) throw Error('Date de livraison invalide.');
    const id=uuid.toUpperCase();
    return {type:PREFIX,id,numero:'CMD-'+id,clientId:v.clientId,client:short(v.client,150),paiementVerifie:v.paiementVerifie===true,remiseMax,mode:v.mode,adresseLivraison,dateLivraison,note:short(v.note||'',300,0),
      lignes,total:lignes.some(l=>l.ht===null)?null:lignes.reduce((s,l)=>s+l.ht,0),statut:brouillon?'Brouillon':STATES[0],creeLe:date,historique:[{statut:brouillon?'Brouillon':STATES[0],date,source:'saisie opérateur'}]};
  }
  function avancer(c,statut,preuve,date){
    const avant=STATES.indexOf(c.statut), apres=STATES.indexOf(statut);
    if(avant<0||apres!==avant+1||(apres===1&&c.paiementVerifie!==true)) throw Error('Vérifie l’état précédent.');
    const type=['','declaration-envoi','confirmation-mohamed','statut-mohamed','statut-mohamed','preuve-livraison','facture-ebp'][apres];
    if(preuve?.type!==type||Number.isNaN(Date.parse(date))) throw Error('Preuve du statut manquante.');
    const reference=short(preuve.reference,160);
    return {...c,statut,historique:[...c.historique,{statut,date,source:type,reference}]};
  }
  const eur=n=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n/100);
  function message(c){
    if(c.total===null)return c.lignes.map(l=>l.ref+' × '+l.q/1000+' · '+(l.pu===null?'Prix à confirmer':eur(l.pu)+' HT/unité')).join('\n');
    return ['ODICOLOR · '+c.numero,'Client : '+c.client,'Mode : '+(c.mode==='retrait'?'Retrait au dépôt':'Livraison'),
      ...c.lignes.map(l=>l.ref+' · '+l.designation+' × '+(l.q/1000)+' · '+eur(l.pu)+' HT/unité'+(l.remise?' · remise '+l.remise/100+' %':'')+' = '+eur(l.ht)+' HT'),
      'Total HT : '+eur(c.total),c.adresseLivraison?'Adresse : '+c.adresseLivraison:null,c.dateLivraison?'Date demandée : '+c.dateLivraison:null,c.note?'Préparation / livraison : '+c.note:null,
      'Mohamed, peux-tu confirmer la disponibilité et la préparation ?'].filter(Boolean).join('\n');
  }
  function destination(c,tel){
    if(c.statut!==STATES[0]) throw Error('Cette commande a déjà été déclarée transmise.');
    if(c.paiementVerifie!==true) throw Error('Vérifie les conditions de règlement avant l’envoi.');
    if(!/^[1-9]\d{8,14}$/.test(tel)) throw Error('Configure le numéro professionnel de Mohamed dans Réglages.');
    return 'https://wa.me/'+tel+'?text='+encodeURIComponent(message(c));
  }
  function valide(c,cle) {
    try {
      if(c.type!==PREFIX||cle!==PREFIX+c.id||!Array.isArray(c.historique)||c.historique.length<1||c.historique.length>STATES.length||typeof c.paiementVerifie!=='boolean')return false;
      const base=construire({...c,lignes:c.lignes.map(l=>({...l,q:l.q/1000,pu:l.pu===null?null:l.pu/100,remise:l.remise/100}))},{uuid:c.id,date:c.creeLe,remiseMax:c.remiseMax,brouillon:c.statut==='Brouillon'});
      if(base.numero!==c.numero||base.total!==c.total||base.adresseLivraison!==c.adresseLivraison||base.dateLivraison!==c.dateLivraison||!c.lignes.every((l,i)=>Object.keys(base.lignes[i]).every(k=>base.lignes[i][k]===l[k])))return false;
      let courant=base;
      for(let i=1;i<c.historique.length;i++){
        const e=c.historique[i];if(Date.parse(e.date)<Date.parse(courant.historique.at(-1).date))return false;
        courant=avancer(courant,e.statut,{type:e.source,reference:e.reference},e.date);
      }
      return courant.statut===c.statut&&courant.historique.every((e,i)=>Object.keys(e).every(k=>e[k]===c.historique[i]?.[k]));
    } catch {return false;}
  }
  const api=Object.freeze({PREFIX,STATES,construire,avancer,eur,message,destination,valide});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.ODICOLOR_COMMANDES=api;
})(typeof globalThis!=='undefined'?globalThis:this);
