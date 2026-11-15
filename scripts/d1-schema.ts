import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {authOptions} from '../src/lib/auth';
import {migrateSqlite} from './sqlite-migrations';
import {databaseExport} from './export-cloudflare';

// Empty, in-memory schema only. No live database, accounts, env file or network.
export async function emptyApplicationSchema(){
  const database=new Database(':memory:');
  try{
    await migrateSqlite(database,authOptions(database,'schema-generation-only-never-used-for-login'),{stamp:()=> '1970-01-01T00:00:00.000Z'});
    return databaseExport(database);
  }finally{database.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==2)throw new Error('Usage: tsx scripts/d1-schema.ts');
  const {sql}=await emptyApplicationSchema();
  await fs.mkdir('migrations/cloudflare',{recursive:true});
  // Frozen baseline: refuse to rewrite a migration that may already be applied.
  await fs.writeFile('migrations/cloudflare/0001_application_baseline.sql',
    '-- Empty D1 baseline: Better Auth 1.7.19 plus application migrations 001-008.\n'+
    '-- Apply only to an empty target. Existing imports require explicit adoption.\n'+
    '-- Do not edit after applying; add a numbered D1 migration instead.\n'+sql,{flag:'wx'});
  console.log('Created the empty D1 baseline. No live data was read.');
}
