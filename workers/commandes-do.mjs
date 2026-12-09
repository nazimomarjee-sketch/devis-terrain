// Durable Object SQLite : UN par magasin = source de vérité des commandes. NON déployé.
// Écrivain unique (portes d'entrée/sortie du DO) + transactionSync : une requête est appliquée ENTIÈREMENT ou pas du tout.
// Journal d'audit : ajout seul, garanti par des déclencheurs SQL (aucune API ne peut le modifier ni l'effacer).
// Appareils : seule l'empreinte SHA-256 du jeton est conservée ; révocation par appareil ; aucun secret dans le dépôt.
import {Serveur,executer,rep,lireJeton,sha256} from './commandes-suivi.mjs';
const ROLES=['vendeur','magasin','ebp','direction'];
const SCHEMA=[
 'CREATE TABLE IF NOT EXISTS commandes(id TEXT PRIMARY KEY, json TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS recus(cle TEXT PRIMARY KEY, json TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS audit(n INTEGER PRIMARY KEY, json TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS pieces(reference TEXT PRIMARY KEY, json TEXT NOT NULL, commande TEXT)',
 'CREATE TABLE IF NOT EXISTS appareils(hash TEXT PRIMARY KEY, json TEXT NOT NULL)',
 "CREATE TRIGGER IF NOT EXISTS audit_pas_de_modification BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'journal en ajout seul'); END",
 "CREATE TRIGGER IF NOT EXISTS audit_pas_de_suppression BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'journal en ajout seul'); END"];
const egalConstant=(a,b)=>{if(a.length!==b.length)return false;let r=0;for(let i=0;i<a.length;i++)r|=a.charCodeAt(i)^b.charCodeAt(i);return r===0;};
const hex=n=>[...crypto.getRandomValues(new Uint8Array(n))].map(b=>b.toString(16).padStart(2,'0')).join('');
export class MagasinDO{
  constructor(ctx,env){
    this.ctx=ctx;this.env=env||{};this.sql=ctx.storage.sql;this.magasin=this.env.MAGASIN_ID||'M1';
    this.horloge=()=>new Date().toISOString();
    const init=()=>{for(const q of SCHEMA)this.sql.exec(q);this._charger();};
    if(ctx.blockConcurrencyWhile)ctx.blockConcurrencyWhile(async()=>init());else init();
  }
  _lignes(q,...b){return this.sql.exec(q,...b).toArray();}
  _charger(){
    this.srv=new Serveur({horloge:()=>this.horloge()});this.appareils=new Map();
    for(const r of this._lignes('SELECT hash,json FROM appareils'))this.appareils.set(r.hash,JSON.parse(r.json));
    const pieces=this._lignes('SELECT json,commande FROM pieces');
    this.srv.importer({v:1,commandes:this._lignes('SELECT json FROM commandes').map(r=>JSON.parse(r.json)),
      recus:this._lignes('SELECT cle,json FROM recus').map(r=>[r.cle,JSON.parse(r.json)]),
      audit:this._lignes('SELECT json FROM audit ORDER BY n').map(r=>JSON.parse(r.json)),
      pieces:pieces.map(r=>JSON.parse(r.json)),piecesUtilisees:pieces.filter(r=>r.commande).map(r=>[JSON.parse(r.json).reference,r.commande])});
    this.srv.sessions.clear();
  }
  // Applique `action` (qui modifie this.srv) puis écrit TOUT ce qui a changé dans une seule transaction.
  _transaction(action){
    const s=this.srv,n0=s.audit.length,recus0=s.recus.size,util0=s.piecesUtilisees.size;
    const avantCmd=new Map([...s.commandes].map(([k,v])=>[k,JSON.stringify(v)])),avantApp=new Map([...this.appareils].map(([k,v])=>[k,JSON.stringify(v)]));
    try{
      const r=action();
      this.ctx.storage.transactionSync(()=>{
        for(const [k,v] of s.commandes){const j=JSON.stringify(v);if(avantCmd.get(k)!==j)this.sql.exec('INSERT INTO commandes(id,json) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json',k,j);}
        [...s.recus].slice(recus0).forEach(([k,v])=>this.sql.exec('INSERT INTO recus(cle,json) VALUES(?,?)',k,JSON.stringify(v)));
        s.audit.slice(n0).forEach(e=>this.sql.exec('INSERT INTO audit(n,json) VALUES(?,?)',e.n,JSON.stringify(e)));
        [...s.piecesUtilisees].slice(util0).forEach(([ref,cmd])=>this.sql.exec('UPDATE pieces SET commande=? WHERE reference=?',cmd,ref));
        for(const [h,a] of this.appareils){const j=JSON.stringify(a);if(avantApp.get(h)!==j)this.sql.exec('INSERT INTO appareils(hash,json) VALUES(?,?) ON CONFLICT(hash) DO UPDATE SET json=excluded.json',h,j);} // lignes modifiées seulement (quota d'écritures)
      });
      return r;
    }catch(e){this._charger();throw e;} // échec : la mémoire repart de ce qui est réellement stocké
  }
  async _estAdmin(req){
    const t=lireJeton(req.headers.get('authorization')),h=this.env.ODICOLOR_ADMIN_HASH;
    return !!t&&typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)&&egalConstant(await sha256(t),h);
  }
  _json(corps,statut=200){return new Response(JSON.stringify(corps),{status:statut,headers:{'Content-Type':'application/json; charset=utf-8'}});}
  async fetch(request){
    const url=new URL(request.url),chemin=url.pathname;
    const m=request.headers.get('x-magasin');if(/^[A-Z0-9]{1,8}$/.test(m||''))this.magasin=m; // en-tête posé par le Worker d'entrée (le DO n'est pas joignable de l'extérieur)
    try{
      if(chemin.startsWith('/admin/'))return await this._routeAdmin(request,chemin.slice(6));
      const jeton=lireJeton(request.headers.get('authorization')),h=jeton&&await sha256(jeton),app=h&&this.appareils.get(h);
      if(!app||app.actif!==true)return this._json({erreur:'Authentification requise.'},401);
      const cle=h;
      if(!this.srv.sessions.has(cle)){
        this._transaction(()=>this.srv.ouvrirSession(cle,{utilisateur:app.utilisateur,role:app.role,magasinId:app.role==='ebp'||app.role==='direction'?null:this.magasin}));
      }
      const corps=['GET','HEAD'].includes(request.method)?'':await request.text();
      const lecture=['GET','HEAD'].includes(request.method);
      const r=lecture?executer(this.srv,cle,{methode:request.method,chemin,corps}):this._transaction(()=>executer(this.srv,cle,{methode:request.method,chemin,corps})); // une lecture n'écrit jamais
      return this._json(r.corps,r.statut);
    }catch{return this._json({erreur:'Service indisponible.'},503);}
  }
  async _routeAdmin(request,chemin){
    if(!(await this._estAdmin(request)))return this._json({erreur:'Authentification requise.'},401);
    const lire=async()=>{const t=await request.text();if(t.length>2_000_000)throw Error('gros');return t?JSON.parse(t):{};};
    if(request.method==='GET'&&chemin==='/appareils')return this._json({appareils:[...this.appareils].map(([h,a])=>({id:h.slice(0,12),nom:a.nom,utilisateur:a.utilisateur,role:a.role,actif:a.actif,creeLe:a.creeLe,revoqueLe:a.revoqueLe||null}))});
    if(request.method==='POST'&&chemin==='/appareils'){
      const b=await lire();
      if(!ROLES.includes(b.role)||typeof b.nom!=='string'||!b.nom.trim()||b.nom.length>60||typeof b.utilisateur!=='string'||!/^[a-z0-9_-]{2,30}$/.test(b.utilisateur))return this._json({erreur:'Appareil invalide.'},400);
      const jeton=this.magasin+'.'+hex(24),h=await sha256(jeton);
      this._transaction(()=>{this.appareils.set(h,{nom:b.nom.trim(),utilisateur:b.utilisateur,role:b.role,actif:true,creeLe:this.horloge()});this.srv._tracer({type:'admin',action:'appareil-cree',appareil:h.slice(0,12),utilisateur:b.utilisateur,role:b.role});});
      return this._json({id:h.slice(0,12),jeton,avertissement:'Ce jeton n’est affiché qu’une fois ; seule son empreinte est conservée.'},201);
    }
    if(request.method==='POST'&&chemin==='/revoquer'){
      const b=await lire(),cible=[...this.appareils].filter(([h])=>typeof b.id==='string'&&b.id.length>=8&&h.startsWith(b.id));
      if(cible.length!==1)return this._json({erreur:'Appareil introuvable.'},404);
      const [h,a]=cible[0];
      this._transaction(()=>{a.actif=false;a.revoqueLe=this.horloge();this.srv.revoquer(h);this.srv.sessions.delete(h);this.srv._tracer({type:'admin',action:'appareil-revoque',appareil:h.slice(0,12)});});
      return this._json({revoque:h.slice(0,12)});
    }
    if(request.method==='GET'&&chemin==='/audit')return this._json({audit:this._lignes('SELECT json FROM audit ORDER BY n').map(r=>JSON.parse(r.json))});
    if(request.method==='GET'&&chemin==='/sauvegarde'){
      const etat={...this.srv.exporter(),appareils:[...this.appareils]};
      return this._json({format:'odicolor-commandes-v1',le:this.horloge(),empreinte:await sha256(JSON.stringify(etat)),etat});
    }
    if(request.method==='POST'&&chemin==='/restaurer'){
      const b=await lire();
      if(b.confirmer!=='RESTAURER'||b.sauvegarde?.format!=='odicolor-commandes-v1')return this._json({erreur:'Confirmation ou format manquant.'},400);
      if(await sha256(JSON.stringify(b.sauvegarde.etat))!==b.sauvegarde.empreinte)return this._json({erreur:'Empreinte de la sauvegarde invalide : restauration refusée.'},422);
      if(this.srv.commandes.size||this.appareils.size||this.srv.audit.length)return this._json({erreur:'Restauration refusée : le magasin n’est pas vide (aucun écrasement).'},409);
      const {appareils,...etat}=b.sauvegarde.etat;
      this.ctx.storage.transactionSync(()=>{
        etat.commandes.forEach(c=>this.sql.exec('INSERT INTO commandes(id,json) VALUES(?,?)',c.id,JSON.stringify(c)));
        etat.recus.forEach(([k,v])=>this.sql.exec('INSERT INTO recus(cle,json) VALUES(?,?)',k,JSON.stringify(v)));
        etat.audit.forEach(e=>this.sql.exec('INSERT INTO audit(n,json) VALUES(?,?)',e.n,JSON.stringify(e)));
        const util=new Map(etat.piecesUtilisees);etat.pieces.forEach(p=>this.sql.exec('INSERT INTO pieces(reference,json,commande) VALUES(?,?,?)',p.reference,JSON.stringify(p),util.get(p.reference)||null));
        appareils.forEach(([h,a])=>this.sql.exec('INSERT INTO appareils(hash,json) VALUES(?,?)',h,JSON.stringify(a)));
      });
      this._charger();
      this._transaction(()=>this.srv._tracer({type:'admin',action:'restauration',commandes:etat.commandes.length}));
      return this._json({restaure:etat.commandes.length});
    }
    return this._json({erreur:'Introuvable.'},404);
  }
}
