import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
type Value = string | number | null;
export function openDatabase(path:string, migrations=resolve('drizzle')) {
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
 const db=new DatabaseSync(path);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
 db.exec('CREATE TABLE IF NOT EXISTS _ryadom_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL)');
 try{
 const files=new Set(readdirSync(migrations).filter(f=>f.endsWith('.sql')));
 // A migration the database has applied but the disk no longer has is a broken deployment, not a silent older schema: fail at startup where it is seen.
 for(const row of db.prepare('SELECT name FROM _ryadom_migrations').all() as {name:string}[])if(!files.has(row.name))throw new Error(`Applied migration is missing: ${row.name}`);
 for(const name of [...files].sort()){
  const sql=readFileSync(resolve(migrations,name),'utf8');
  // The checksum covers the SQL, not the whitespace around it. A file that only
  // gained or lost its trailing newline is the same migration, and the house
  // style asks for that newline in every file. The canonical hash is the one
  // that counts, and a row written by the old runner is brought to it the
  // first time it is seen, so the check works in both directions from then on.
  const raw=createHash('sha256').update(sql).digest('hex');
  const canonical=createHash('sha256').update(sql.replace(/\s+$/,'')).digest('hex');
  const previous=db.prepare('SELECT checksum FROM _ryadom_migrations WHERE name=?').get(name);
  if(previous){
   if(previous.checksum!==canonical){
    // The row holds the hash of the file as it was, so the file itself did not
    // change and the row can be brought to the canonical form.
    if(previous.checksum!==raw)throw new Error(`Applied migration changed: ${name}`);
    db.prepare('UPDATE _ryadom_migrations SET checksum=? WHERE name=?').run(canonical,name);
   }
   continue;
  }
  db.exec('BEGIN IMMEDIATE');try{db.exec(sql);db.prepare('INSERT INTO _ryadom_migrations VALUES (?,?)').run(name,canonical);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 }
 }catch(e){db.close();throw e;}
 class Prepared{
  constructor(readonly sql:string,readonly values:Value[]=[]){}
  bind(...values:Value[]){return new Prepared(this.sql,values);}
  async first<T>(column?:string){const row=db.prepare(this.sql).get(...this.values);return (column?row?.[column]:row??null) as T;}
  async all<T>(){const results=db.prepare(this.sql).all(...this.values);return {results:results as T[],success:true,meta:{changes:0}};}
  execute(){const result=db.prepare(this.sql).run(...this.values);return {success:true,results:[],meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};}
  async run(){return this.execute();}
 }
 const binding={prepare:(sql:string)=>new Prepared(sql),batch:async(statements:Prepared[])=>{
  db.exec('BEGIN IMMEDIATE');try{const results=statements.map(statement=>statement.execute());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}
 }} as unknown as D1Database;
 return {binding,close:()=>db.close()};
}
