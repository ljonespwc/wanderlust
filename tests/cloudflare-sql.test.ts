import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {all,first,commit} from '../src/lib/cloudflare/sql';
import {query} from '../src/lib/sql-types';
import {HttpError} from '../src/lib/errors';

test('D1 admission guards roll back conflicts, revoked permissions and late failures with their side effects',async()=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']}));
  const key=Symbol.for('__cloudflare-context__'),before=Reflect.get(globalThis,key);
  try{
    const db=await runtime.getD1Database('DB');Reflect.set(globalThis,key,{env:{DB:db}});
    await db.batch([
      db.prepare(await fs.readFile('migrations/cloudflare/0002_atomic_write_guards.sql','utf8')),
      db.prepare('CREATE TABLE trip(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,title TEXT NOT NULL)'),
      db.prepare('CREATE TABLE member(user_id TEXT PRIMARY KEY)'),
      db.prepare('CREATE TABLE event(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL REFERENCES trip(id),title TEXT NOT NULL)'),
      db.prepare("INSERT INTO trip VALUES('one',1,'original')"),db.prepare("INSERT INTO member VALUES('owner')")
    ]);
    const guards=[{query:query("SELECT 1 FROM trip WHERE id='one' AND revision=?",1),error:new HttpError('Version conflict.',409)},
      {query:query('SELECT 1 FROM member WHERE user_id=?','owner'),error:new HttpError('Permission revoked.',403)}];
    const edit=(id:string)=>commit([query("UPDATE trip SET title=?,revision=revision+1 WHERE id='one'",id),query("INSERT INTO event VALUES(?,'one',?)",id,id)],guards);
    const outcomes=await Promise.allSettled([edit('first'),edit('second')]);
    assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
    const rejected=outcomes.find(r=>r.status==='rejected') as PromiseRejectedResult;assert.equal(rejected.reason.status,409);
    assert.equal((await first<{revision:number}>(query("SELECT revision FROM trip WHERE id='one'")))?.revision,2);
    assert.equal((await all(query('SELECT * FROM event'))).length,1);
    const snapshot=await first(query("SELECT * FROM trip WHERE id='one'"));
    // A permission check before I/O does not authorize a later write.
    assert.ok(await first(guards[1].query));await db.prepare('DELETE FROM member').run();
    await assert.rejects(commit([query("UPDATE trip SET title='forbidden' WHERE id='one'"),query("INSERT INTO event VALUES('bad','one','bad')")],[guards[1]]),{status:403});
    assert.deepEqual(await first(query("SELECT * FROM trip WHERE id='one'")),snapshot);
    // An ordinary SQL failure after a successful write rolls back the batch too.
    await assert.rejects(commit([query("UPDATE trip SET title='must roll back' WHERE id='one'"),query("INSERT INTO event VALUES('late','missing','bad')")]),/FOREIGN KEY/);
    assert.deepEqual(await first(query("SELECT * FROM trip WHERE id='one'")),snapshot);
    assert.equal((await all(query('SELECT * FROM event'))).length,1);
    assert.deepEqual(await all(query('SELECT * FROM cloudflare_write_guards')),[]);
  }finally{if(before===undefined)Reflect.deleteProperty(globalThis,key);else Reflect.set(globalThis,key,before);await runtime.dispose();}
});
