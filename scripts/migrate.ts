import fs from 'node:fs';
import path from 'node:path';
import { getMigrations } from 'better-auth/db/migration';
import { authOptions } from '../src/lib/auth';
import { db } from '../src/lib/db';
const migrations = await getMigrations(authOptions());
await migrations.runMigrations();
db().exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
for (const name of fs.readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort()) {
  if (db().prepare('SELECT name FROM schema_migrations WHERE name=?').get(name)) continue;
  // Table rebuilds require FK enforcement off on this connection. Validate
  // every reference inside the transaction before committing and restore it.
  db().pragma('foreign_keys = OFF');
  try {db().transaction(()=>{
    db().exec(fs.readFileSync(path.join('migrations',name),'utf8'));
    if((db().pragma('foreign_key_check') as unknown[]).length)throw new Error(`Migration ${name} would break a reference.`);
    db().prepare('INSERT INTO schema_migrations VALUES (?,?)').run(name,new Date().toISOString());
  })();}finally{db().pragma('foreign_keys = ON');}
  console.log(`Applied ${name}`);
}
console.log('Migrations complete.');
