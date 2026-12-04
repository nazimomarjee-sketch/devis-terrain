export const CHEMIN_TARIF_CARSYSTEM='/api/carsystem/tarif';
// Source privée de vente, aucune lecture de fichier public ou de fournisseur.
// Toujours derrière la session propriétaire; pas de journal ni d'écriture.
const exact=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const texte=(s,n)=>typeof s==='string'&&s===s.trim()&&s.length>0&&s.length<=n&&!/[\x00-\x1f\x7f<>]/.test(s);
const entier=(x,max)=>Number.isSafeInteger(x)&&x>=1&&x<=max;
function date(v) {
  if(typeof v!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v))return false;
  const t=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
}
const paris = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
export function lireTarifCarsystem(secret,maintenant) {
  if(typeof secret!=='string'||!secret||secret.length>16000)return null;
  try {
    const doc=JSON.parse(secret), parts=Object.fromEntries(paris.formatToParts(maintenant).map(x=>[x.type,x.value]));
    const aujourdhui=[parts.year,parts.month,parts.day].join('-');
    if(!date(aujourdhui)||!exact(doc,['version','marque','nature','devise','source','articles'])||
        doc.version!==1||doc.marque!=='Carsystem'||doc.nature!=='tarif_vente_ht'||doc.devise!=='EUR'||
        !exact(doc.source,['libelle','confirmeLe'])||!texte(doc.source.libelle,140)||
        !date(doc.source.confirmeLe)||doc.source.confirmeLe>aujourdhui||
        // Reconfirmation opérationnelle ODICOLOR, pas une date d’expiration du fournisseur.
        Date.parse(aujourdhui+'T00:00:00Z')-Date.parse(doc.source.confirmeLe+'T00:00:00Z')>=30*86400000||
        !Array.isArray(doc.articles)||!doc.articles.length||doc.articles.length>150)return null;
    const vus=new Set();
    for(const a of doc.articles) {
      if(!exact(a,['reference','designation','unite','paliers'])||typeof a.reference!=='string'||
          !/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,59}$/.test(a.reference)||a.reference.trim()!==a.reference||
          !texte(a.designation,200)||!texte(a.unite,80)||!Array.isArray(a.paliers)||!a.paliers.length||a.paliers.length>30)return null;
      const cle=a.reference.toUpperCase().replace(/^CAR +(?=\d)/,'CAR')+'\0'+a.unite.toLowerCase();
      if(vus.has(cle))return null;
      vus.add(cle);
      let q=0,prix=Infinity;
      for(const p of a.paliers) {
        if(!exact(p,['quantiteMin','puHtCentimes'])||!entier(p.quantiteMin,100000)||
            !entier(p.puHtCentimes,100000000)||p.quantiteMin<=q||p.puHtCentimes>prix)return null;
        q=p.quantiteMin; prix=p.puHtCentimes;
      }
    }
    return doc;
  } catch { return null; }
}
