// Serveur de test local : le VRAI Worker d'entrée (workers/commandes-app.mjs) + DO SQLite émulé (node:sqlite) + assets préparés. Données fictives.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import worker from '../workers/commandes-app.mjs';
import {MagasinDO} from '../workers/commandes-do.mjs';
import {ctxSqlite} from './_do-sqlite.mjs';
import {sha256} from '../workers/commandes-suivi.mjs';
const racine=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),assets=path.join(racine,'.commandes-assets');
export const ADMIN='admin-fictif-0123456789abcdef';
export async function demarrer({fichierSqlite=':memory:'}={}){
  const ctx=ctxSqlite(fichierSqlite);let n=0,vivant=new MagasinDO(ctx,{ODICOLOR_ADMIN_HASH:await sha256(ADMIN)});
  const horloge=()=>new Date(Date.UTC(2026,11,9,8,0,0)+(n++)*1000).toISOString();vivant.horloge=horloge;
  const ctl={coupure:false,requetes:[],redemarrerDO(){vivant=new MagasinDO(ctx,{ODICOLOR_ADMIN_HASH:sha256sync});vivant.horloge=horloge;},ctx};
  const sha256sync=await sha256(ADMIN);
  const env={ODICOLOR_MAGASINS:'M1',
    ASSETS:{fetch:async r=>{const p=path.join(assets,new URL(r.url).pathname.replace(/^\//,''));return fs.existsSync(p)?new Response(fs.readFileSync(p),{status:200}):new Response('',{status:404});}},
    MAGASIN:{idFromName:x=>x,get:()=>({fetch:r=>vivant.fetch(r)})}};
  const srv=http.createServer(async(req,res)=>{
    if(ctl.coupure){req.socket.destroy();return;}
    const chunks=[];for await(const c of req)chunks.push(c);
    const url='http://'+req.headers.host+req.url;ctl.requetes.push(req.method+' '+req.url);
    const r=await worker.fetch(new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)}),env);
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const origine='http://127.0.0.1:'+srv.address().port;
  const admin=async(m,chemin,corps)=>{const r=await fetch(origine+'/admin/M1'+chemin,{method:m,headers:{authorization:'Bearer '+ADMIN,'content-type':'application/json'},body:corps?JSON.stringify(corps):undefined});return {statut:r.status,corps:await r.json()};};
  return {origine,ctl,admin,fermer:()=>new Promise(r=>{srv.closeAllConnections?.();srv.close(r);})};
}
