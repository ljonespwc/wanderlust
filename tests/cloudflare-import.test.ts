import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {databaseExport} from '../scripts/export-cloudflare';
import {verifyCloudflareImport} from '../scripts/verify-cloudflare-import';

test('D1 import verification preserves typed values, rowids, pagination and sequence history',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-import-')),source=new Database(':memory:');
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']}));
  try{
    source.exec('CREATE TABLE parent(id TEXT PRIMARY KEY); CREATE TABLE child(id TEXT PRIMARY KEY,parent TEXT REFERENCES parent(id),value TEXT,integer_value INTEGER,real_value REAL,binary BLOB); CREATE INDEX child_parent ON child(parent); CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT,value TEXT);');
    source.prepare('INSERT INTO parent(rowid,id) VALUES(?,?)').run(42,'parent');
    const insert=source.prepare('INSERT INTO child(rowid,id,parent,value,integer_value,real_value,binary) VALUES(?,?,?,?,?,?,?)');
    for(let i=0;i<55;i++)insert.run(100+i*2,'child-'+i,'parent',"Quotes '\"; NUL\0 snow 雪",9223372036854775800n,12.345678901234567,Buffer.from([0,255,1]));
    source.exec("INSERT INTO events(id,value) VALUES(99,'deleted'); DELETE FROM events;");
    const cloud=await runtime.getD1Database('DB');
    // Exercise independently committed statements, as in the real import path.
    for(const sql of databaseExport(source).statements)await cloud.prepare(sql).run();
    const read=async(sql:string)=>(await cloud.prepare(sql).all<Record<string,unknown>>()).results;
    const output=path.join(root,'verified'),result=await verifyCloudflareImport(source,read,output);assert.equal(result.rows,56);assert.equal(result.tables,3);
    const restored=new Database(path.join(output,'wanderlust.sqlite'));try{assert.deepEqual(databaseExport(restored).tables,databaseExport(source).tables);assert.equal(restored.prepare("INSERT INTO events(value) VALUES('next')").run().lastInsertRowid,100);}finally{restored.close();}
    assert.equal((await fs.stat(path.join(output,'wanderlust.sqlite'))).mode&0o777,0o600);await assert.rejects(verifyCloudflareImport(source,read,output),/EEXIST/);
    await cloud.prepare("UPDATE child SET value='changed' WHERE id='child-0'").run();await assert.rejects(verifyCloudflareImport(source,read,path.join(root,'mismatch')),/fingerprint mismatch/);await assert.rejects(fs.stat(path.join(root,'mismatch','verification.json')),/ENOENT/);
    await cloud.exec('CREATE TABLE unexpected(id TEXT)');await assert.rejects(verifyCloudflareImport(source,read,path.join(root,'schema')),/schema differs/);
  }finally{source.close();await runtime.dispose();await fs.rm(root,{recursive:true,force:true});}
});
