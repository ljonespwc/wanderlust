import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {databaseExport,exportCloudflare} from '../scripts/export-cloudflare';

test('cloud export preserves values, row order, foreign keys and sequence high-water marks',()=>{
  const source=new Database(':memory:'),target=new Database(':memory:');
  try{
    source.pragma('foreign_keys = ON');target.pragma('foreign_keys = ON');
    source.exec('CREATE TABLE parent(id TEXT PRIMARY KEY); CREATE TABLE child(id TEXT PRIMARY KEY, parent TEXT REFERENCES parent(id), value TEXT, binary BLOB); CREATE INDEX child_parent ON child(parent); CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT,value TEXT);');
    source.prepare('INSERT INTO parent VALUES(?)').run('p');
    source.prepare('INSERT INTO child(rowid,id,parent,value,binary) VALUES(?,?,?,?,?)').run(42,'c','p',"Quotes '\"; DROP TABLE parent;\nNUL\0snow 雪",Buffer.from([0,255,1]));
    source.exec("INSERT INTO events(id,value) VALUES(99,'deleted'); DELETE FROM events;");
    const exported=databaseExport(source);
    target.transaction(()=>target.exec(exported.sql))();
    assert.deepEqual(databaseExport(target).tables,exported.tables);
    assert.equal((target.prepare('SELECT rowid FROM child').get() as {rowid:number}).rowid,42);
    assert.equal(target.prepare("INSERT INTO events(value) VALUES('next')").run().lastInsertRowid,100);
    assert.deepEqual(target.pragma('foreign_key_check'),[]);
    assert.throws(()=>target.prepare('INSERT INTO child VALUES(?,?,?,?)').run('bad','missing','',null));
  }finally{source.close();target.close();}
});

test('private export includes referenced photos and avatars, excludes other files and refuses overwrite',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-export-'));
  const snapshot=path.join(root,'snapshot'),output=path.join(root,'export');
  try{
    await fs.mkdir(path.join(snapshot,'uploads'),{recursive:true});
    const database=new Database(path.join(snapshot,'wanderlust.sqlite'));
    database.exec('CREATE TABLE media(filename TEXT, thumbnail TEXT); CREATE TABLE user(image TEXT);');
    database.prepare('INSERT INTO media VALUES(?,?)').run('photo.webp','thumb.webp');
    const avatar='avatar-00000000-0000-0000-0000-000000000001.webp';
    database.prepare('INSERT INTO user VALUES(?)').run('/api/avatar/00000000-0000-0000-0000-000000000001');
    database.close();
    for(const name of ['photo.webp','thumb.webp',avatar,'unreferenced.webp'])await fs.writeFile(path.join(snapshot,'uploads',name),name);
    const before=await fs.readFile(path.join(snapshot,'wanderlust.sqlite'));
    assert.deepEqual(await exportCloudflare(snapshot,output),{tables:2,objects:3});
    assert.deepEqual((await fs.readdir(path.join(output,'uploads'))).sort(),[avatar,'photo.webp','thumb.webp'].sort());
    assert.equal((await fs.stat(path.join(output,'database.sql'))).mode&0o777,0o600);
    assert.deepEqual(await fs.readFile(path.join(snapshot,'wanderlust.sqlite')),before);
    await assert.rejects(exportCloudflare(snapshot,output),/EEXIST/);
    await fs.unlink(path.join(snapshot,'uploads','photo.webp'));
    await assert.rejects(exportCloudflare(snapshot,path.join(root,'missing')),/ENOENT/);
    await assert.rejects(fs.stat(path.join(root,'missing','manifest.json')),/ENOENT/);
  }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('export handles current-size Scout contexts and rejects SQL beyond the D1 limit',()=>{
  const database=new Database(':memory:');
  try{
    database.exec('CREATE TABLE jobs(context TEXT)');
    database.prepare('INSERT INTO jobs VALUES(?)').run(JSON.stringify({text:'x'.repeat(60_000)}));
    assert.doesNotThrow(()=>databaseExport(database));
    database.prepare('UPDATE jobs SET context=?').run('x'.repeat(100_000));
    assert.throws(()=>databaseExport(database),/100 KB/);
  }finally{database.close();}
});
