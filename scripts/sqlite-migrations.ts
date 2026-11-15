import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type {BetterAuthOptions} from 'better-auth';
import {getMigrations} from 'better-auth/db/migration';

// Shared by the Node operator command and the empty-schema compatibility test.
// Never run the SQLite table-rebuild migrations directly against D1.
export async function migrateSqlite(database:Database.Database,options:BetterAuthOptions,{stamp=()=>new Date().toISOString(),applied=(_name:string)=>{}}={}){
  const migrations=await getMigrations({...options,database});
  await migrations.runMigrations();
  database.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for(const name of fs.readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort()){
    if(database.prepare('SELECT name FROM schema_migrations WHERE name=?').get(name))continue;
    database.pragma('foreign_keys = OFF');
    try{
      database.transaction(()=>{
        database.exec(fs.readFileSync(path.join('migrations',name),'utf8'));
        if((database.pragma('foreign_key_check') as unknown[]).length)throw new Error(`Migration ${name} would break a reference.`);
        database.prepare('INSERT INTO schema_migrations VALUES (?,?)').run(name,stamp());
      })();
    }finally{database.pragma('foreign_keys = ON');}
    applied(name);
  }
}
