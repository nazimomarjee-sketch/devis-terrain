'use strict';
// Lecture d’un import précisément approuvé. Cette source ne prouve ni factures ni avoirs.
const CHEMIN='/api/charlie/portefeuille';
const TOTAL='Total HT EBP', DEC='Décembre HT', STATUT='Statut contrôle', A_CONTROLER='À contrôler';
const id=(p,x)=>typeof x==='string'&&new RegExp('^'+p+'[A-Za-z0-9]{14}$').test(x);
const annee=x=>typeof x==='string'&&/^20\d\d$/.test(x)?Number(x):null;
function cents(x) {
  if(typeof x!=='number'||!Number.isFinite(x)||Math.abs(x)>100000000)return null;
  const c=Math.round(x*100);
  return Number.isSafeInteger(c)&&Math.abs(c-x*100)<0.00001?c:null;
}
function creerPortefeuille({client,table,lot,depuis:deb,anneeFichier:an,decembre=false}={}) {
  const depuis=annee(deb), anneeFichier=annee(an);
  if(!id('tbl',table)||!id('rec',lot)||depuis===null||anneeFichier===null||depuis>anneeFichier||typeof client?.table!=='function')return null;
  const avecDecembre=decembre===true;
  const champs=[TOTAL,STATUT,...(avecDecembre?[DEC]:[])];
  const indispo=()=>({statut:503,corps:{erreur:'Portefeuille non disponible.'}});
  let attente;
  return async function lire() {
    if(attente)return attente;
    attente=(async()=>{
      try{
        const r=await client.table(table,{champs,maximum:2,formule:'RECORD_ID()="'+lot+'"'});
        if(!Array.isArray(r)||r.length!==1||r[0]?.id!==lot)return indispo();
        const f=r[0].fields;
        if(!f||f[STATUT]!==A_CONTROLER||!Object.hasOwn(f,TOTAL))return indispo();
        const totalCentimes=cents(f[TOTAL]);
        if(totalCentimes===null||totalCentimes<0)return indispo();
        let decembreCentimes=null;
        if(avecDecembre&&Object.hasOwn(f,DEC)){
          decembreCentimes=cents(f[DEC]);
          if(decembreCentimes===null)return indispo();
        }
        // Projection exacte : ni identifiants, ni libellés de clients, ni notes, ni texte brut.
        return {statut:200,corps:{source:'airtable_import_ebp',nature:'portefeuille_non_factures',controle:'a_controler',
          depuis,anneeFichier,arreteConnu:false,totalCentimes,decembreCentimes,decembreProvisoire:true}};
      }catch{return indispo();}
    })().finally(()=>{attente=null;});
    return attente;
  };
}
module.exports={CHEMIN,creerPortefeuille};
