import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {avatarFilename} from '../src/lib/profile';

type Cell = null|string|number|bigint|Buffer;
type Schema = {type:string;name:string;sql:string};
const identifier=(value:string)=>`"${value.replaceAll('"','""')}"`;
function literal(value:Cell):string {
  if(value===null)return 'NULL';
  if(typeof value==='number'&&!Number.isFinite(value))throw new Error('Non-finite database value.');
  if(typeof value==='number'||typeof value==='bigint')return String(value);
  if(typeof value!=='string')return `X'${Buffer.from(value).toString('hex')}'`;
  // Use hex only for NULs. Encoding every string as hex would double large
  // Scout contexts and unnecessarily exceed D1's 100 KB SQL statement limit.
  return value.includes('\0')?`CAST(X'${Buffer.from(value,'utf8').toString('hex')}' AS TEXT)`:`'${value.replaceAll("'","''")}'`;
}
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export function databaseExport(database:Database.Database) {
  return database.transaction(()=>{
    if(database.pragma('integrity_check',{simple:true})!=='ok'||(database.pragma('foreign_key_check') as unknown[]).length)throw new Error('Source database failed integrity checks.');
    const schema=database.prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all() as Schema[];
    if(schema.some(s=>s.type==='trigger'&&!s.name.startsWith('day_name_')))throw new Error('Review trigger import order before exporting this schema.');
    const tables=schema.filter(s=>s.type==='table');
    const statements=['PRAGMA defer_foreign_keys = ON;',...tables.map(s=>s.sql+';')];
    // Remote imports may commit statement batches independently, so deferred
    // checks alone cannot protect child-first inserts. Load parents first.
    const pending=[...tables],ordered:Schema[]=[],complete=new Set<string>();
    const dependencies=new Map(tables.map(table=>[table.name,(database.prepare(`PRAGMA foreign_key_list(${identifier(table.name)})`).all() as {table:string}[]).map(f=>f.table)]));
    while(pending.length){
      const index=pending.findIndex(table=>dependencies.get(table.name)!.every(parent=>complete.has(parent)));
      if(index<0)throw new Error('Review cyclic or external foreign-key dependencies before exporting this schema.');
      const [table]=pending.splice(index,1);ordered.push(table);complete.add(table.name);
    }
    const manifest:Record<string,{rows:number;sha256:string}>={};
    for(const table of ordered){
      const columns=(database.prepare(`PRAGMA table_xinfo(${identifier(table.name)})`).all() as {name:string;hidden:number}[]).filter(c=>!c.hidden).map(c=>c.name);
      const withoutRowid=/\bWITHOUT\s+ROWID\b/i.test(table.sql);
      if(!withoutRowid&&columns.some(c=>['rowid','_rowid_','oid'].includes(c.toLowerCase())))throw new Error('Review shadowed row identifiers before export.');
      // Media and Scout currently order by rowid. Preserve it, including gaps.
      const selected=withoutRowid?columns:['rowid',...columns];
      const names=selected.map(identifier).join(',');
      const rows=database.prepare(`SELECT ${names} FROM ${identifier(table.name)} ORDER BY ${withoutRowid?columns.map(identifier).join(','):'rowid'}`).raw().safeIntegers().all() as Cell[][];
      const encoded=rows.map(values=>values.map(literal).join(','));
      manifest[table.name]={rows:rows.length,sha256:hash(encoded.join('\n'))};
      statements.push(...encoded.map(values=>`INSERT INTO ${identifier(table.name)} (${names}) VALUES (${values});`));
    }
    // Install naming triggers after the restored rows. Importing existing
    // contents must not invalidate their cache or schedule fresh paid work.
    statements.push(...schema.filter(s=>s.type!=='table').map(s=>s.sql+';'));
    // Deleted AUTOINCREMENT rows can leave a higher high-water mark than MAX(id).
    const sequence=database.prepare("SELECT 1 FROM sqlite_schema WHERE name='sqlite_sequence'").get();
    if(sequence){
      const rows=database.prepare('SELECT name,seq FROM sqlite_sequence').safeIntegers().all() as {name:string;seq:bigint}[];
      for(const row of rows){
        statements.push(`DELETE FROM sqlite_sequence WHERE name=${literal(row.name)};`);
        statements.push(`INSERT INTO sqlite_sequence(name,seq) VALUES(${literal(row.name)},${literal(row.seq)});`);
      }
    }
    if(statements.some(sql=>Buffer.byteLength(sql)>100_000))throw new Error('A statement exceeds the D1 100 KB SQL limit. Use a reviewed bound-parameter import for this snapshot.');
    return {sql:statements.join('\n')+'\n',statements,tables:manifest};
  })();
}

// Input must be a completed database+uploads backup, not the running data folder.
// This tool is offline: it never contacts Cloudflare or changes the source.
export async function exportCloudflare(snapshotDirectory:string,outputDirectory:string){
  const source=path.resolve(snapshotDirectory),output=path.resolve(outputDirectory);
  if(source===output||output.startsWith(source+path.sep))throw new Error('Export outside the source backup.');
  await fs.mkdir(output,{mode:0o700}); // Existing outputs are never overwritten.
  const database=new Database(path.join(source,'wanderlust.sqlite'),{readonly:true,fileMustExist:true});
  try{
    const dump=databaseExport(database);
    const media=database.prepare('SELECT filename,thumbnail FROM media').all() as {filename:string;thumbnail:string}[];
    const avatars=(database.prepare('SELECT image FROM user WHERE image IS NOT NULL').all() as {image:string}[]).flatMap(row=>{
      const name=avatarFilename(row.image);
      if(row.image.startsWith('/api/avatar/')&&!name)throw new Error('Unrecognized avatar filename.');
      return name?[name]:[];
    });
    const files=[...new Set([...media.flatMap(row=>[row.filename,row.thumbnail]),...avatars])].filter(Boolean).sort();
    await fs.mkdir(path.join(output,'uploads'),{mode:0o700});
    const objects:Record<string,{bytes:number;sha256:string}>={};
    for(const name of files){
      if(path.basename(name)!==name||name==='.'||name==='..')throw new Error('Unsafe upload filename.');
      const bytes=await fs.readFile(path.join(source,'uploads',name));
      await fs.writeFile(path.join(output,'uploads',name),bytes,{mode:0o600,flag:'wx'});
      objects[name]={bytes:bytes.length,sha256:hash(bytes)};
    }
    await fs.writeFile(path.join(output,'database.sql'),dump.sql,{mode:0o600,flag:'wx'});
    await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({format:1,createdAt:new Date().toISOString(),databaseSha256:hash(dump.sql),tables:dump.tables,objects},null,2)+'\n',{mode:0o600,flag:'wx'});
    return {tables:Object.keys(dump.tables).length,objects:files.length};
  }finally{database.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [source,output,...extra]=process.argv.slice(2);
  if(!source||!output||extra.length)throw new Error('Usage: tsx scripts/export-cloudflare.ts COMPLETED_BACKUP_DIRECTORY NEW_PRIVATE_EXPORT_DIRECTORY');
  const result=await exportCloudflare(source,output);
  console.log(`Exported ${result.tables} tables and ${result.objects} referenced files. Contains private account data; keep outside Git.`);
}
