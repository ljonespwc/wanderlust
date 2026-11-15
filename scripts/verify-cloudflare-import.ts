import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {databaseExport} from './export-cloudflare';

type Row=Record<string,unknown>;
type Schema={type:string;name:string;sql:string};
type Read=(sql:string)=>Promise<Row[]>;
const identifier=(value:string)=>`"${value.replaceAll('"','""')}"`;
const schemaSql="SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT IN ('d1_migrations','cloudflare_write_guards') ORDER BY type,name";
const normalized=(schema:Schema[])=>schema.map(row=>({...row,sql:row.sql.replace(/\s+/g,' ').trim()}));
function cell(row:Row,index:number):null|string|number|bigint|Buffer{
  const type=row['t'+index],value=row['c'+index];
  if(type==='null'&&value===null)return null;
  if(type==='text'&&typeof value==='string')return value;
  if(type==='integer'&&typeof value==='string'&&/^-?\d+$/.test(value))return BigInt(value);
  if(type==='real'&&typeof value==='number'&&Number.isFinite(value))return value;
  if(type==='blob'&&typeof value==='string'&&/^(?:[a-f\d]{2})*$/i.test(value))return Buffer.from(value,'hex');
  throw new Error('Unexpected database cell encoding; no completion record written.');
}
// Read-only against D1. Run while all writers are stopped, or against an unbound
// rehearsal database. A count alone is insufficient: preserve rowids and types.
export async function verifyCloudflareImport(source:Database.Database,read:Read,output:string){
  const expected=databaseExport(source),schema=source.prepare(schemaSql).all() as Schema[];
  const remote=await read(schemaSql) as Schema[];
  if(JSON.stringify(normalized(remote))!==JSON.stringify(normalized(schema)))throw new Error('Imported schema differs from the prepared source.');
  if((await read('PRAGMA foreign_key_check')).length)throw new Error('Imported database has broken foreign keys.');
  await fs.mkdir(output,{mode:0o700});
  const filename=path.join(output,'wanderlust.sqlite');
  await fs.writeFile(filename,'',{mode:0o600,flag:'wx'});
  const copy=new Database(filename);let rowsCopied=0;
  try{
    copy.pragma('foreign_keys = OFF');
    for(const table of schema.filter(row=>row.type==='table'))copy.exec(table.sql);
    for(const table of schema.filter(row=>row.type==='table')){
      const columns=(source.prepare(`PRAGMA table_xinfo(${identifier(table.name)})`).all() as {name:string;hidden:number}[]).filter(c=>!c.hidden).map(c=>c.name);
      const withoutRowid=/\bWITHOUT\s+ROWID\b/i.test(table.sql),selected=withoutRowid?columns:['rowid',...columns];
      const projection=selected.map((name,index)=>{const q=identifier(name);return `typeof(${q}) AS t${index},CASE typeof(${q}) WHEN 'integer' THEN CAST(${q} AS TEXT) WHEN 'blob' THEN hex(${q}) ELSE ${q} END AS c${index}`;}).join(',');
      const ordering=withoutRowid?columns.map(identifier).join(','):'rowid';
      const insert=copy.prepare(`INSERT INTO ${identifier(table.name)} (${selected.map(identifier).join(',')}) VALUES (${selected.map(()=>'?').join(',')})`);
      for(let offset=0;;offset+=50){
        const rows=await read(`SELECT ${projection} FROM ${identifier(table.name)} ORDER BY ${ordering} LIMIT 50 OFFSET ${offset}`);
        copy.transaction(()=>{for(const row of rows)insert.run(...selected.map((_,index)=>cell(row,index)));})();
        rowsCopied+=rows.length;if(rows.length<50)break;
      }
    }
    for(const entry of schema.filter(row=>row.type!=='table'))copy.exec(entry.sql);
    copy.pragma('foreign_keys = ON');
    if(source.prepare("SELECT 1 FROM sqlite_schema WHERE name='sqlite_sequence'").get()){
      const sequences=await read('SELECT name,CAST(seq AS TEXT) AS seq FROM sqlite_sequence');
      const tables=new Set(schema.filter(row=>row.type==='table').map(row=>row.name));
      copy.exec('DELETE FROM sqlite_sequence');
      for(const row of sequences)if(tables.has(String(row.name)))copy.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)').run(row.name,BigInt(String(row.seq)));
      const sourceSequence=source.prepare('SELECT name,seq FROM sqlite_sequence ORDER BY name').safeIntegers().all();
      const actualSequence=copy.prepare('SELECT name,seq FROM sqlite_sequence ORDER BY name').safeIntegers().all();
      if(JSON.stringify(sourceSequence,(_,v)=>typeof v==='bigint'?v.toString():v)!==JSON.stringify(actualSequence,(_,v)=>typeof v==='bigint'?v.toString():v))throw new Error('Sequence high-water marks differ from the source.');
    }
    const actual=databaseExport(copy);
    for(const [name,table] of Object.entries(expected.tables))if(JSON.stringify(actual.tables[name])!==JSON.stringify(table))throw new Error('Imported table fingerprint mismatch: '+name);
    const result={schemaMatches:true,allTableFingerprintsMatch:true,rowidsPreserved:true,sequencesPreserved:true,tables:Object.keys(expected.tables).length,rows:rowsCopied};
    await fs.writeFile(path.join(output,'verification.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});
    return result;
  }finally{copy.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [sourceFile,databaseName,output,...extra]=process.argv.slice(2);
  if(!sourceFile||!databaseName||!output||extra.length||!/^wanderlust-[a-z\d-]+$/.test(databaseName))throw new Error('Usage: tsx scripts/verify-cloudflare-import.ts PREPARED_SQLITE WANDERLUST_DATABASE NEW_PRIVATE_OUTPUT_DIRECTORY');
  const source=new Database(path.resolve(sourceFile),{readonly:true,fileMustExist:true});
  const read:Read=async sql=>{
    let stdout:string;
    try{({stdout}=await promisify(execFile)(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute',databaseName,'--remote','--env','','--json','--command',sql],{maxBuffer:32*1024*1024,timeout:60_000}));}
    catch{throw new Error('D1 read failed; no private query results were logged. The incomplete local copy is not verified.');}
    const response=JSON.parse(stdout) as {success:boolean;results:Row[]}[];
    if(response.length!==1||!response[0].success||!Array.isArray(response[0].results))throw new Error('Unexpected D1 response.');
    return response[0].results;
  };
  try{console.log(JSON.stringify(await verifyCloudflareImport(source,read,path.resolve(output))));}finally{source.close();}
}
