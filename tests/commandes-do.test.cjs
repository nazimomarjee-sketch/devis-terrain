'use strict';
// Durable Object SQLite émulé (node:sqlite) : persistance, redémarrage, transactions, audit en ajout seul, révocation, sauvegarde/restauration.
const {test}=require('node:test');
const a=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const saisie={clientId:'recBBBBBBBBBBBBBB',client:'Garage fictif',paiementVerifie:true,mode:'retrait',note:'RAS',lignes:[{ref:'ABC2',designation:'Produit fictif',q:'3',pu:'9,99',remise:'10'}]};
const U='01234567-abcd-4567-8abc-0123456789ab';
const ADMIN='admin-fictif-0123456789abcdef';
async function dos(fichier){
 const {MagasinDO}=await import('../workers/commandes-do.mjs'),{ctxSqlite}=await import('./_do-sqlite.mjs'),{sha256}=await import('../workers/commandes-suivi.mjs');
 const env={ODICOLOR_ADMIN_HASH:await sha256(ADMIN),MAGASIN_ID:'M1'};
 let n=0;const ouvrir=()=>{const ctx=ctxSqlite(fichier);const d=new MagasinDO(ctx,env);d.horloge=()=>new Date(Date.UTC(2026,11,9,8,0,n++)).toISOString();return {d,ctx};};
 const appel=(d,methode,chemin,{jeton,corps}={})=>d.fetch(new Request('https://x.invalid'+chemin,{method:methode,headers:jeton?{authorization:'Bearer '+jeton}:{},body:corps===undefined?undefined:JSON.stringify(corps)})).then(async r=>({statut:r.status,corps:await r.json()}));
 return {ouvrir,appel};
}
async function equipe(h,d){
 const J={};
 for(const [k,role,u] of [['v','vendeur','nazim'],['v2','vendeur','autre'],['m','magasin','mohamed'],['e','ebp','rapprochement'],['dir','direction','direction']]){
  const r=await h.appel(d,'POST','/admin/appareils',{jeton:ADMIN,corps:{nom:'Appareil '+k,utilisateur:u,role}});a.equal(r.statut,201);J[k]=r.corps.jeton;J[k+'Id']=r.corps.id;
 }
 return J;
}
test('persistance : après redémarrage du DO (nouvelle instance, même SQLite) rien n’est perdu ni dupliqué',async()=>{
 const f=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'do-')),'m1.sqlite'),h=await dos(f);
 let {d}=h.ouvrir();const J=await equipe(h,d);
 const r=await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-creation-0001',uuid:U,commande:saisie,urgence:'urgente',transmettre:true}});
 a.equal(r.statut,200);a.equal(r.corps.commande.statut,'Transmise');a.equal(r.corps.commande.urgence,'urgente');
 ({d}=h.ouvrir()); // redémarrage
 const l=await h.appel(d,'GET','/api/commandes',{jeton:J.m});a.equal(l.corps.commandes.length,1);a.equal(l.corps.commandes[0].statut,'Transmise');
 const rejeu=await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-creation-0001',uuid:U,commande:saisie,urgence:'urgente',transmettre:true}});a.equal(rejeu.corps.dejaRecu,true);
 const c=l.corps.commandes[0];
 const x=await h.appel(d,'POST','/api/commandes/avancer',{jeton:J.m,corps:{opId:'op-confirm-0001',id:c.id,revisionLue:c.revision,vers:'Confirmée par Mohamed'}});a.equal(x.corps.statut,'applique');
 ({d}=h.ouvrir());
 const v=await h.appel(d,'GET','/api/commandes/'+c.id,{jeton:J.v});a.equal(v.corps.commande.statut,'Confirmée par Mohamed');a.equal(v.corps.commande.journal.length,3);
 const compte=await h.appel(d,'GET','/api/commandes',{jeton:J.v});a.equal(compte.corps.commandes.length,1);
});
test('authentification individuelle et révocation par appareil, effective immédiatement et après redémarrage',async()=>{
 const h=await dos(':memory:');let {d}=h.ouvrir();const J=await equipe(h,d);
 a.equal((await h.appel(d,'GET','/api/commandes/moi',{jeton:J.v})).corps.role,'vendeur');
 a.equal((await h.appel(d,'GET','/api/commandes/moi')).statut,401);
 a.equal((await h.appel(d,'GET','/api/commandes/moi',{jeton:'M1.'+'0'.repeat(48)})).statut,401);
 a.equal((await h.appel(d,'GET','/admin/appareils',{jeton:J.v})).statut,401); // un jeton d'utilisateur n'ouvre pas l'administration
 const rv=await h.appel(d,'POST','/admin/revoquer',{jeton:ADMIN,corps:{id:J.vId}});a.equal(rv.statut,200);
 a.equal((await h.appel(d,'GET','/api/commandes/moi',{jeton:J.v})).statut,401);
 a.equal((await h.appel(d,'GET','/api/commandes/moi',{jeton:J.m})).statut,200); // les autres appareils continuent
 const liste=await h.appel(d,'GET','/admin/appareils',{jeton:ADMIN});a.equal(liste.corps.appareils.filter(x=>!x.actif).length,1);
 a.ok(!JSON.stringify(liste.corps).includes(J.v)); // jamais de jeton dans les listes
 const sqlTout=JSON.stringify(h.ouvrir().ctx.db.prepare('SELECT json FROM appareils').all());a.ok(!sqlTout.includes(J.v)&&!sqlTout.includes(J.m)); // seule l'empreinte est stockée
 // redémarrage : la révocation persiste
 ({d}=h.ouvrir());a.equal((await h.appel(d,'GET','/api/commandes/moi',{jeton:J.v})).statut,401);
});
test('rôles côté serveur : le vendeur ne confirme pas, le magasin ne crée pas, direction lecture seule, magasin aveugle avant transmission',async()=>{
 const h=await dos(':memory:');const {d}=h.ouvrir();const J=await equipe(h,d);
 let r=await h.appel(d,'POST','/api/commandes/creer',{jeton:J.m,corps:{opId:'op-m-creer-01',uuid:U,commande:saisie}});a.equal(r.corps.statut,'refuse');
 r=await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-v-creer-01',uuid:U,commande:saisie}});const c=r.corps.commande;a.equal(c.statut,'À envoyer');
 a.equal((await h.appel(d,'GET','/api/commandes',{jeton:J.m})).corps.commandes.length,0);
 a.equal((await h.appel(d,'GET','/api/commandes/'+c.id,{jeton:J.v2})).statut,404);
 r=await h.appel(d,'POST','/api/commandes/avancer',{jeton:J.dir,corps:{opId:'op-dir-0001',id:c.id,revisionLue:c.revision,vers:'Transmise'}});a.equal(r.corps.statut,'refuse');
 r=await h.appel(d,'POST','/api/commandes/avancer',{jeton:J.v,corps:{opId:'op-v-trans-01',id:c.id,revisionLue:c.revision,vers:'Transmise'}});a.equal(r.corps.statut,'applique');
 r=await h.appel(d,'POST','/api/commandes/avancer',{jeton:J.v,corps:{opId:'op-v-conf-001',id:c.id,revisionLue:c.revision+1,vers:'Confirmée par Mohamed'}});a.equal(r.corps.statut,'refuse');
 a.equal((await h.appel(d,'GET','/api/commandes',{jeton:J.m})).corps.commandes.length,1);
 // signalement d'indisponibilité par le magasin, avec contrôle de la référence
 const cur=(await h.appel(d,'GET','/api/commandes/'+c.id,{jeton:J.m})).corps.commande;
 r=await h.appel(d,'POST','/api/commandes/signaler',{jeton:J.m,corps:{opId:'op-m-sign-001',id:c.id,revisionLue:cur.revision,indisponibles:[{ref:'ZZZ',motif:'x'}]}});a.equal(r.corps.statut,'refuse');
 r=await h.appel(d,'POST','/api/commandes/signaler',{jeton:J.m,corps:{opId:'op-m-sign-002',id:c.id,revisionLue:cur.revision,indisponibles:[{ref:'ABC2',motif:'Rupture, retour jeudi'}]}});a.equal(r.corps.statut,'applique');
 a.equal((await h.appel(d,'GET','/api/commandes/'+c.id,{jeton:J.v})).corps.commande.indisponibles[0].motif,'Rupture, retour jeudi');
 r=await h.appel(d,'POST','/api/commandes/signaler',{jeton:J.v,corps:{opId:'op-v-sign-001',id:c.id,revisionLue:cur.revision+1,indisponibles:[]}});a.equal(r.corps.statut,'refuse');
});
test('journal d’audit en ajout seul : ni API ni SQL ne peuvent le modifier ou l’effacer',async()=>{
 const h=await dos(':memory:');const {d,ctx}=h.ouvrir();const J=await equipe(h,d);
 await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-v-creer-01',uuid:U,commande:saisie}});
 await h.appel(d,'POST','/api/commandes/creer',{jeton:J.m,corps:{opId:'op-m-creer-01',uuid:U,commande:saisie}}); // refus tracé
 const au=(await h.appel(d,'GET','/admin/audit',{jeton:ADMIN})).corps.audit;
 a.ok(au.some(e=>e.type==='refus')&&au.some(e=>e.type==='ecriture')&&au.some(e=>e.type==='admin'&&e.action==='appareil-cree'));
 a.deepEqual(au.map(e=>e.n),au.map((_,i)=>i+1));
 a.throws(()=>ctx.storage.sql.exec('UPDATE audit SET json=? WHERE n=1','{}'),/ajout seul/);
 a.throws(()=>ctx.storage.sql.exec('DELETE FROM audit WHERE n=1'),/ajout seul/);
 a.equal((await h.appel(d,'GET','/admin/audit',{jeton:J.v})).statut,401);
 a.equal((await h.appel(d,'DELETE','/admin/audit',{jeton:ADMIN})).statut,404);
});
test('transaction atomique : une panne d’écriture ne laisse aucune écriture partielle et la mémoire revient à l’état stocké',async()=>{
 const h=await dos(':memory:');const {d,ctx}=h.ouvrir();const J=await equipe(h,d);
 await h.appel(d,'GET','/api/commandes/moi',{jeton:J.v}); // ouvre la session (tracée) avant la mesure
 const compte=()=>ctx.db.prepare('SELECT count(*) n FROM audit').get().n+ctx.db.prepare('SELECT count(*) n FROM recus').get().n+ctx.db.prepare('SELECT count(*) n FROM commandes').get().n;
 const base=compte();
 const vrai=ctx.storage.sql.exec;let n=0;
 ctx.storage.sql.exec=(q,...b)=>{if(/^INSERT INTO audit/.test(q)&&++n===2)throw Error('disque plein');return vrai(q,...b);};
 const r=await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-v-creer-01',uuid:U,commande:saisie,transmettre:true}});
 a.equal(r.statut,503);
 ctx.storage.sql.exec=vrai;
 a.equal(compte(),base); // aucune écriture partielle (audit, reçus, commandes)
 a.equal(ctx.db.prepare('SELECT count(*) n FROM commandes').get().n,0);
 a.equal((await h.appel(d,'GET','/api/commandes',{jeton:J.v})).corps.commandes.length,0);
 const ok=await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-v-creer-01',uuid:U,commande:saisie,transmettre:true}});a.equal(ok.corps.statut,'applique'); // même opId : repris proprement
});
test('sauvegarde et restauration vérifiées : empreinte contrôlée, jamais d’écrasement, état identique',async()=>{
 const h=await dos(':memory:');let {d}=h.ouvrir();const J=await equipe(h,d);
 await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-v-creer-01',uuid:U,commande:saisie,transmettre:true}});
 const s=(await h.appel(d,'GET','/admin/sauvegarde',{jeton:ADMIN})).corps;a.equal(s.format,'odicolor-commandes-v1');
 const h2=await dos(':memory:');const {d:neuf}=h2.ouvrir();
 a.equal((await h2.appel(neuf,'POST','/admin/restaurer',{jeton:ADMIN,corps:{sauvegarde:s}})).statut,400); // pas de confirmation
 const trafiquee=JSON.parse(JSON.stringify(s));trafiquee.etat.commandes[0].total=1;
 a.equal((await h2.appel(neuf,'POST','/admin/restaurer',{jeton:ADMIN,corps:{sauvegarde:trafiquee,confirmer:'RESTAURER'}})).statut,422);
 const r=await h2.appel(neuf,'POST','/admin/restaurer',{jeton:ADMIN,corps:{sauvegarde:s,confirmer:'RESTAURER'}});a.equal(r.corps.restaure,1);
 a.equal((await h2.appel(neuf,'POST','/admin/restaurer',{jeton:ADMIN,corps:{sauvegarde:s,confirmer:'RESTAURER'}})).statut,409); // jamais d'écrasement
 const l=await h2.appel(neuf,'GET','/api/commandes',{jeton:J.m});a.equal(l.corps.commandes.length,1);a.equal(l.corps.commandes[0].statut,'Transmise'); // jetons conservés (empreintes)
 const rejeu=await h2.appel(neuf,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-v-creer-01',uuid:U,commande:saisie,transmettre:true}});a.equal(rejeu.corps.dejaRecu,true);
 const apres=(await h2.appel(neuf,'GET','/admin/sauvegarde',{jeton:ADMIN})).corps;a.deepEqual(apres.etat.commandes,s.etat.commandes);
});
test('administration refusée sans secret configuré ou avec un mauvais secret',async()=>{
 const {MagasinDO}=await import('../workers/commandes-do.mjs'),{ctxSqlite}=await import('./_do-sqlite.mjs');
 const d=new MagasinDO(ctxSqlite(),{});
 for(const jeton of [undefined,ADMIN,'x'.repeat(30)]){
  const r=await d.fetch(new Request('https://x.invalid/admin/appareils',{method:'GET',headers:jeton?{authorization:'Bearer '+jeton}:{}}));a.equal(r.status,401);
 }
});
test('quota gratuit : une lecture n’écrit aucune ligne SQL ; une écriture ne réécrit que ce qui change',async()=>{
 const h=await dos(':memory:');const {d,ctx}=h.ouvrir();const J=await equipe(h,d);
 await h.appel(d,'GET','/api/commandes/moi',{jeton:J.v}); // ouvre la session (une écriture d'audit, une fois)
 let ecritures=0;const vrai=ctx.storage.sql.exec;ctx.storage.sql.exec=(q,...b)=>{if(!/^\s*SELECT/i.test(q))ecritures++;return vrai(q,...b);};
 for(let i=0;i<20;i++)await h.appel(d,'GET','/api/commandes',{jeton:J.v});
 a.equal(ecritures,0);
 await h.appel(d,'POST','/api/commandes/creer',{jeton:J.v,corps:{opId:'op-v-creer-01',uuid:U,commande:saisie}});
 a.ok(ecritures<=4,'écritures : '+ecritures); // commande + reçu + 1 audit (+ marge) ; pas les 5 appareils
});
