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
export async function lireComptes(sel,{client,table,photosAutorisees}){
  if(!TABLE.test(table||''))return panne();
  try{
    if(!sel.id){
      const {fiches,suite}=await client.pageComptes(table,sel.offset);
      const sortie=fiches.map(compte);
      if(new Set(sortie.map(x=>x.id)).size!==sortie.length)return panne();
      return r(200,{fiches:sortie,suite:suite?coder(suite):null});
    }
    const rows=await client.table(table,{champs:[NOM,VILLE,ADRESSE,STATUT,...(photosAutorisees?[PHOTOS]:[])],maximum:2,
      formule:'RECORD_ID()="'+sel.id+'"'});
    if(!rows.length)return absent();
    if(rows.length!==1||rows[0]?.id!==sel.id)return panne();
    const ap=photosAutorisees&&Array.isArray(rows[0].fields[PHOTOS])?rows[0].fields[PHOTOS]:[];
    const photos=ap.slice(0,PMAX).map(meta).filter(Boolean);
    return r(200,{...compte(rows[0]),adresse:propre(rows[0].fields[ADRESSE],180),total:ap.length,
      photos:[...new Set(photos.map(a=>a.id))].map(id=>({id}))});
  }catch{return panne();}
}
