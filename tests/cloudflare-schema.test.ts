import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import Database from 'better-sqlite3';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {emptyApplicationSchema} from '../scripts/d1-schema';
import {databaseExport} from '../scripts/export-cloudflare';

test('versioned D1 schema matches the current auth/application schema and enforces its constraints',async()=>{
  const expected=await emptyApplicationSchema(),local=new Database(':memory:');
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']}));
  try{
    for(const name of (await fs.readdir('migrations/cloudflare')).filter(n=>n.endsWith('.sql')).sort())local.exec(await fs.readFile('migrations/cloudflare/'+name,'utf8'));
    const actual=databaseExport(local);
    // The only cloud-only table implements atomic admission; it has no data.
    assert.equal((local.prepare('SELECT count(*) n FROM cloudflare_write_guards').get() as {n:number}).n,0);
    assert.deepEqual(actual.statements.filter(sql=>!sql.startsWith('CREATE TABLE cloudflare_write_guards')),expected.statements,'D1 migrations must track auth and application schema changes');
    const cloud=await runtime.getD1Database('DB');
    await cloud.batch(actual.statements.map(sql=>cloud.prepare(sql)));
    assert.equal((await cloud.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all()).results.length,29);
    assert.equal(await cloud.prepare('SELECT count(*) n FROM schema_migrations').first('n'),11);
    assert.deepEqual((await cloud.prepare('PRAGMA foreign_key_check').all()).results,[]);
    await assert.rejects(cloud.prepare("INSERT INTO trip_members VALUES('missing-trip','missing-user','owner')").run(),/FOREIGN KEY/);
    await assert.rejects(cloud.batch(actual.statements.map(sql=>cloud.prepare(sql))),/already exists/);
    assert.equal(await cloud.prepare("SELECT value FROM app_settings WHERE key='maintenance'").first('value'),'0');
  }finally{local.close();await runtime.dispose();}
});
