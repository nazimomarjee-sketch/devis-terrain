const PREFIX='/api/fiches-airtable';
const AMAX=80, PMAX=30, OCTETS=8*1024*1024;
const NOM='Établissement', VILLE='Ville', PHOTOS='Photos terrain';
const ID=/^rec[A-Za-z0-9]{14}$/;
const ATT=/^att[A-Za-z0-9]{14}$/;
const TABLE=/^tbl[A-Za-z0-9]{14}$/;
const MIME=new Set(['image/jpeg','image/png','image/webp']);
// Airtable documents airtableusercontent.com for expiring attachment URLs.
// Exact production host allowlist, never arbitrary subdomains or signed URLs sent to the browser.
const HOTES=new Set(['v5.airtableusercontent.com']);
const r=(statut,corps)=>({statut,corps});
const absent=()=>r(404,{erreur:'Fiche ou photo non disponible.'});
const panne=()=>r(503,{erreur:'Photos Airtable indisponibles.'});
const propre=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s)?s.trim():null;
const taille=(n)=>Number.isInteger(n)&&n>0&&n<=OCTETS;
function cible(v){
  try{
    if(typeof v!=='string'||v.length>8192||!/^https:\/\//.test(v)||/[\x00-\x20\x7f]/.test(v))return null;
    const u=new URL(v);
    if(u.protocol!=='https:'||!HOTES.has(u.hostname)||u.port||u.username||u.password||u.hash||u.pathname==='/')return null;
    return u.href;
  }catch{return null;}
}
function meta(a){
  const url=cible(a?.url);
  return ATT.test(a?.id||'')&&MIME.has(a.type)&&taille(a.size)&&url?{id:a.id,type:a.type,size:a.size,url}:null;
}
function analyser(x){
  const f=x?.fields;
  if(!ID.test(x?.id||'')||!f||!propre(f[NOM],180)||!Array.isArray(f[PHOTOS])||
      f[PHOTOS].length<1||f[PHOTOS].length>PMAX)throw Error();
  const photos=f[PHOTOS].map(meta).filter(Boolean);
  if(new Set(photos.map(a=>a.id)).size!==photos.length)throw Error();
  return {id:x.id,nom:propre(f[NOM],180),ville:propre(f[VILLE],120),photos,total:f[PHOTOS].length};
}
function signature(type,b){
  if(type==='image/jpeg')return b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255;
  if(type==='image/png')return b.length>=8&&[137,80,78,71,13,10,26,10].every((x,i)=>x===b[i]);
  if(type==='image/webp')return b.length>=12&&[82,73,70,70].every((x,i)=>x===b[i])&&[87,69,66,80].every((x,i)=>x===b[i+8]);
  return false;
}
async function photoSource(transport,a){
  const rep=await transport(a.url,{method:'GET',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Accept:a.type}});
  const contentType=rep.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  const contentLength=rep.headers.get('Content-Length');
  if(!rep.body)return panne();
  const reader=rep.body.getReader();
  let complet=false;
  try{
    if(rep.status!==200||contentType!==a.type||
        (contentLength!==null&&(!/^\d+$/.test(contentLength)||Number(contentLength)!==a.size)))return panne();
    const out=new Uint8Array(a.size);
    let i=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(!(value instanceof Uint8Array)||i+value.length>out.length)return panne();
      out.set(value,i);i+=value.length;
    }
    complet=i===out.length&&signature(a.type,out);
    return complet?{statut:200,octets:out,type:a.type}:panne();
  }finally{if(!complet)try{await reader.cancel();}catch{}}
}
export function routePhotos(path){
  if(path===PREFIX)return {};
  const m=/^\/api\/fiches-airtable\/(rec[A-Za-z0-9]{14})(?:\/photo\/(att[A-Za-z0-9]{14}))?$/.exec(path);
  return m?{id:m[1],attachment:m[2]}:null;
}
export async function lirePhotos(sel,{client,table,transport}){
  if(!TABLE.test(table||''))return panne();
  try{
    const rows=await client.table(table,{champs:[NOM,VILLE,PHOTOS],maximum:sel.id?2:AMAX+1,
      formule:sel.id?'RECORD_ID()="'+sel.id+'"':'NOT({Photos terrain}=BLANK())'});
    if(!Array.isArray(rows))return panne();
    if(!sel.id){
      if(rows.length>AMAX)return panne();
      const fiches=rows.map(analyser);
      if(new Set(fiches.map(x=>x.id)).size!==fiches.length)return panne();
      return r(200,{fiches:fiches.map(({id,nom,ville,total})=>({id,nom,ville,total}))});
    }
    if(!rows.length)return absent();
    if(rows.length!==1||rows[0]?.id!==sel.id)return panne();
    if(!Array.isArray(rows[0]?.fields?.[PHOTOS])||!rows[0].fields[PHOTOS].length)return absent();
    const {id,nom,ville,photos,total}=analyser(rows[0]);
    if(!sel.attachment)return r(200,{id,nom,ville,total,photos:photos.map(a=>({id:a.id}))});
    const a=photos.find(x=>x.id===sel.attachment);
    return a?await photoSource(transport,a):absent();
  }catch{return panne();}
}

const COMPTES='/api/comptes-airtable';
const ADRESSE='Adresse', STATUT='Statut compte';
const CURSEUR=/^[A-Za-z0-9_-]{1,216}$/;
const RAW=/^[A-Za-z0-9._/+=-]{1,160}$/;
const coder=s=>btoa(s).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
function decoder(s){
  if(!CURSEUR.test(s)||s.length%4===1)return null;
  try{
    const v=atob(s.replace(/-/g,'+').replace(/_/g,'/'));
    return RAW.test(v)&&coder(v)===s?v:null;
  }catch{return null;}
}
function compte(x){
  const f=x?.fields;
  if(!ID.test(x?.id||'')||!f)throw Error();
  return {id:x.id,nom:propre(f[NOM],180),ville:propre(f[VILLE],120),
    statut:propre(f[STATUT],60)};
}
export function routeComptes(path){
  if(path===COMPTES)return {};
  const m=/^\/api\/comptes-airtable\/(rec[A-Za-z0-9]{14})$/.exec(path);
  if(m)return {id:m[1]};
  const p=/^\/api\/comptes-airtable\/page\/([A-Za-z0-9_-]{1,216})$/.exec(path);
  const c=p&&decoder(p[1]);return c?{offset:c}:null;
}
const LIENS={
  contacts:{champ:'Contacts',champs:['Contact','Fonction','Décideur','Téléphone']},
  visites:{champ:'Visites & Audits',champs:['Visite / Audit','Date','Personnes rencontrées','Décision']},
  actions:{champ:'Actions',champs:['Action','Date']},
  opportunites:{champ:'Opportunités',champs:['Opportunité','Étape']},
};
const METIER=['Segment','Téléphone','Décideur','Fonction décideur','Fournisseur actuel','Système peinture',
  'Étape commerciale','Dernière interaction','Prochaine action','Date prochaine action',
  ...Object.values(LIENS).map(x=>x.champ)];
const MAX_LIES=24, HIST=3, BACK='Compte lié';
const DISP='disponible', INDISP='indisponible';
function dateJour(v){
  if(typeof v!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v))return null;
  const n=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v?v:null;
}
function dateHeure(v){
  if(typeof v!=='string'||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)||!dateJour(v.slice(0,10)))return null;
  const n=Date.parse(v);
  return Number.isFinite(n)&&new Date(n).toISOString()===(v.includes('.')?v:v.replace('Z','.000Z'))?new Date(n).toISOString():null;
}
function texteCourt(v,max){
  return typeof v==='string' ? propre(v.replace(/[\r\n\t]+/g,' ').replace(/ +/g,' '),max):null;
}
function telephone(v){
  const n=propre(v,36);
  return n&&/^\+?[0-9][0-9 ().-]+$/.test(n)&&n.replace(/\D/g,'').length>=7&&n.replace(/\D/g,'').length<=16?n:null;
}
async function enfants(exact,f,code,id,client){
  const cfg=LIENS[code], brut=f[cfg.champ];
  if(!TABLE.test(id||''))return {etat:INDISP,lignes:[]};
  if(brut===undefined||(Array.isArray(brut)&&!brut.length))return {etat:DISP,lignes:[]};
  if(!Array.isArray(brut)||brut.length>MAX_LIES||brut.some(x=>typeof x!=='string'||!ID.test(x))||
      new Set(brut).size!==brut.length)return {etat:INDISP,lignes:[]};
  try{
    const cible=new Set(brut);
    const cond=brut.map(x=>'RECORD_ID()="'+x+'"');
    const lignes=await client.table(id,{champs:[...cfg.champs,BACK],maximum:brut.length+1,
      formule:cond.length===1?cond[0]:'OR('+cond.join(',')+')'});
    if(!Array.isArray(lignes)||lignes.length!==cible.size||lignes.some(r=>!cible.delete(r?.id)||
        !Array.isArray(r?.fields?.[BACK])||r.fields[BACK].length!==1||r.fields[BACK][0]!==exact))
      return {etat:INDISP,lignes:[]};
    return {etat:DISP,lignes:lignes.map(r=>r.fields)};
  }catch{return {etat:INDISP,lignes:[]};}
}
const canon=v=>v?.normalize('NFC').trim().toLocaleLowerCase('fr');
function contactPrincipal(f,lignes){
  const nom=propre(f['Décideur'],120), role=propre(f['Fonction décideur'],120);
  const c=nom ? lignes.filter(x=>canon(propre(x.Contact,120))===canon(nom)) :
    lignes.filter(x=>x['Décideur']===true&&propre(x.Contact,120));
  const lie=c.length===1?c[0]:null;
  if(!nom&&!lie&&!role)return null;
  return {nom:nom||propre(lie?.Contact,120),role:role||propre(lie?.Fonction,120),telephone:telephone(lie?.['Téléphone'])};
}
const trier=(a,b)=>b.date.localeCompare(a.date)||a.libelle.localeCompare(b.libelle,'fr');
async function vueTravail(exact,f,options){
  const {client,tablesLiees={},maintenant=Date.now}=options;
  const clefs=Object.keys(LIENS);
  const groupes=Object.fromEntries(await Promise.all(clefs.map(async c=>[c,await enfants(exact,f,c,tablesLiees[c],client)])));
  const aujourdhui=new Date(maintenant());
  const local=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(aujourdhui);
  const jourLocal=['year','month','day'].map(k=>local.find(p=>p.type===k).value).join('-');
  const historique=(g,titre,filtre)=>g.flatMap(x=>{
    const date=dateHeure(x.Date),libelle=propre(x[titre],180);
    if(!date||!libelle||Date.parse(date)>+aujourdhui||!filtre(x))return [];
    return [{date,libelle}];
  }).sort(trier).slice(0,HIST);
  // Un rendez-vous daté seul ne démontre pas une rencontre ; jamais de note brute servie.
  const visites=historique(groupes.visites.lignes,'Visite / Audit',
    f=>!!(texteCourt(f['Personnes rencontrées'],1000)||texteCourt(f['Décision'],1000)));
  const actions=historique(groupes.actions.lignes,'Action',()=>true).map(x=>({...x,statut:null}));
  const rencontre=dateJour(f['Dernière interaction']);
  const dernier=visites[0]||null;
  const derniereInteraction=rencontre&&rencontre<=jourLocal&&(!dernier||rencontre>=dernier.date.slice(0,10))?
    {date:rencontre,libelle:null}:dernier;
  const dateProchaine=dateJour(f['Date prochaine action']), action=texteCourt(f['Prochaine action'],500);
  return {
    segment:propre(f.Segment,60),telephone:telephone(f['Téléphone']),contact:contactPrincipal(f,groupes.contacts.lignes),
    fournisseur:propre(f['Fournisseur actuel'],120),systemePeinture:propre(f['Système peinture'],120),
    etape:propre(f['Étape commerciale'],80),
    derniereInteraction,
    prochaineRelance:dateProchaine||action?{date:dateProchaine,libelle:action}:null,
    visites,actions,
    opportunites:groupes.opportunites.lignes.flatMap(x=>{
      const libelle=propre(x['Opportunité'],180),etape=propre(x['Étape'],80);
      return libelle?[{libelle,etape}]:[];
    }).slice(0,HIST),
    lectures:Object.fromEntries(clefs.map(x=>[x,groupes[x].etat])),
  };
}

export async function lireComptes(sel,options){
  const {client,table,photosAutorisees,travailAutorise=false}=options;
  if(!TABLE.test(table||''))return panne();
  try{
    if(!sel.id){
      const {fiches,suite}=await client.pageComptes(table,sel.offset);
      const sortie=fiches.map(compte);
      if(new Set(sortie.map(x=>x.id)).size!==sortie.length)return panne();
      return r(200,{fiches:sortie,suite:suite?coder(suite):null});
    }
    if(!ID.test(sel.id))return absent();
    const rows=await client.table(table,{champs:[NOM,VILLE,ADRESSE,STATUT,...(photosAutorisees?[PHOTOS]:[]),
      ...(travailAutorise?METIER:[])],maximum:2,
      formule:'RECORD_ID()="'+sel.id+'"'});
    if(!rows.length)return absent();
    if(rows.length!==1||rows[0]?.id!==sel.id)return panne();
    const ap=photosAutorisees&&Array.isArray(rows[0].fields[PHOTOS])?rows[0].fields[PHOTOS]:[];
    const photos=ap.slice(0,PMAX).map(meta).filter(Boolean);
    const travail=travailAutorise?await vueTravail(sel.id,rows[0].fields,options):null;
    return r(200,{...compte(rows[0]),adresse:propre(rows[0].fields[ADRESSE],180),total:ap.length,
      photos:[...new Set(photos.map(a=>a.id))].map(id=>({id})),...(travail?{travail}:{})});
  }catch{return panne();}
}
