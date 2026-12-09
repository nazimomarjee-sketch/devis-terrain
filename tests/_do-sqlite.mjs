// Émulation Node du stockage SQLite d'un Durable Object (node:sqlite). Aucune donnée réelle, aucun réseau.
import {DatabaseSync} from 'node:sqlite';
export function ctxSqlite(fichier=':memory:'){
  const db=new DatabaseSync(fichier);
  const exec=(q,...b)=>{const st=db.prepare(q);if(/^\s*(SELECT|PRAGMA)/i.test(q)){const rows=st.all(...b);return {toArray:()=>rows,one:()=>rows[0],[Symbol.iterator]:()=>rows[Symbol.iterator]()};}st.run(...b);return {toArray:()=>[]};};
  return {db,storage:{sql:{exec},transactionSync(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}},blockConcurrencyWhile:async fn=>fn()};
}
