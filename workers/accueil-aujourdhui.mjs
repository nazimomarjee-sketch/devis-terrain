// Projection en lecture seule : pas d’état « fait », « urgent » ou « en retard » inféré d’une échéance.
const FORMATEUR=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
const ID=(type,v)=>typeof v==='string'&&new RegExp('^'+type+'[A-Za-z0-9]{14}$').test(v);
const nettoyer=(s,n)=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f]+/g,' ').trim().slice(0,n):'';
const nomResponsable=s=>nettoyer(s,80).toLowerCase();
const NOMS=new Set(['nazim','nazim omarjee']);
const CHAMPS=['Action','Établissement','Type','Échéance','Prochaine étape','Responsable'];
export const CHEMIN_AUJOURDHUI='/api/accueil/aujourdhui';
export function dateParis(t){
  const p=Object.fromEntries(FORMATEUR.formatToParts(t).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
}
function verifierConfig(brut){
  if(typeof brut!=='string'||brut.length>800)return null;
  try {
    const c=JSON.parse(brut);
    if(!ID('tbl',c?.table)||!Array.isArray(c.dossiersExplicites)||c.dossiersExplicites.length>9||
      !c.dossiersExplicites.every(x=>ID('rec',x)))return null;
    return {table:c.table,autres:new Set(c.dossiersExplicites)};
  }catch{return null;}
}
async function actionsDuJour(client,conf,date){
  if(!conf)return null;
  try{
    const cibles=['LOWER(TRIM({Responsable}&""))="nazim"','LOWER(TRIM({Responsable}&""))="nazim omarjee"',
      ...Array.from(conf.autres,id=>'AND(NOT({Responsable}),RECORD_ID()="'+id+'")')];
    const records=await client.table(conf.table,{champs:CHAMPS,maximum:13,
      formule:'AND({Échéance},DATETIME_FORMAT({Échéance},"YYYY-MM-DD")="'+date+'",OR('+cibles.join(',')+'))'});
    if(records.length>12)return null;
    return records.flatMap(r=>{
      const f=r?.fields, responsable=nomResponsable(f?.Responsable);
      const autorise=NOMS.has(responsable)||(!responsable&&conf.autres.has(r?.id));
      const compte=nettoyer(f?.Établissement,120), titre=nettoyer(f?.Action,150);
      if(!autorise||f['Échéance']!==date||(!titre&&!compte))return [];
      return [{compte:compte||titre,type:nettoyer(f.Type,48),suite:nettoyer(f['Prochaine étape'],220)}];
    });
  }catch{return null;}
}
function premierPrevu(r,date){
  if(r?.statut===404)return {etat:'absente'};
  if(r?.statut===409)return {etat:'conflit'};
  const d=r?.corps;
  if(r?.statut!==200||d?.date!==date||!Array.isArray(d.garages)||!d.garages.length)return {etat:'indisponible'};
  const garage=nettoyer(d.garages[0],160);
  if(!garage)return {etat:'indisponible'};
  return {etat:'prevu',garage,zone:nettoyer(d.zone,12),nombre:d.garages.length};
}
export async function lireAccueilAujourdhui({client,config,planning,maintenant=Date.now}){
  const date=dateParis(maintenant());
  const [actions,plan]=await Promise.all([
    actionsDuJour(client,verifierConfig(config),date),Promise.resolve().then(()=>planning(date)).catch(()=>null)]);
  return {statut:200,corps:{date,source:'Airtable',actions,laurent:premierPrevu(plan,date)}};
}
