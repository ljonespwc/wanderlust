import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import Database from 'better-sqlite3';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {databaseExport} from '../scripts/export-cloudflare';
import {activityStatements,type ActivityEvent} from '../src/lib/activity-plan';
import {commit,all} from '../src/lib/cloudflare/sql';
import {query} from '../src/lib/sql-types';

test('D1 activity coalescing, reaction Undo and recipient checks stay inside the contribution transaction',async()=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']}));
  const context=Symbol.for('__cloudflare-context__'),prior=Reflect.get(globalThis,context),local=new Database(':memory:');
  try{
    const db=await runtime.getD1Database('DB');Reflect.set(globalThis,context,{env:{DB:db}});
    for(const file of (await fs.readdir('migrations/cloudflare')).filter(f=>f.endsWith('.sql')).sort())local.exec(await fs.readFile('migrations/cloudflare/'+file,'utf8'));
    await db.batch(databaseExport(local).statements.map(sql=>db.prepare(sql)));
    await db.batch([
      ...['actor','one','two','outsider'].map(id=>db.prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)').bind(id,id,id+'@fixture.invalid')),
      db.prepare("INSERT INTO trips(id,title,created_at,updated_at) VALUES('trip','Original','now','now')"),
      ...['actor','one','two'].map(id=>db.prepare("INSERT INTO trip_members VALUES('trip',?,'owner')").bind(id))
    ]);
    type EventRow={id:number;recipient_id:string;kind:string;title:string;baseline:string;latest:string;read_at:number|null;created_at:number;updated_at:number};
    const events=()=>all<EventRow>(query('SELECT * FROM activity ORDER BY recipient_id,id'));
    const base:ActivityEvent={tripId:'trip',actorId:'actor',kind:'idea',entityId:'idea',title:'A possibility'};
    await commit([...activityStatements(base,100000),...activityStatements({...base,kind:'edit',title:'Better'},100001),...activityStatements({...base,kind:'photo'},100002)]);
    let rows=await events();assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.recipient_id),['one','two']);assert.deepEqual(rows.map(r=>r.kind),['idea','idea']);
    assert.equal(new Set(rows.map(r=>r.updated_at)).size,2);assert.ok(rows.every(r=>r.updated_at>r.created_at));
    await commit([query('DELETE FROM activity')]);
    const reaction={...base,kind:'reaction',baseline:'none',latest:'love'};
    await commit(activityStatements(reaction,200000));rows=await events();const initial=rows.map(r=>r.id);
    await commit([query('UPDATE activity SET read_at=1'),...activityStatements({...reaction,baseline:'love',latest:'interested'},200001)]);
    rows=await events();assert.deepEqual(rows.map(r=>r.id),initial);assert.ok(rows.every(r=>r.baseline==='none'&&r.latest==='interested'&&r.read_at===null));
    await commit(activityStatements({...reaction,baseline:'interested',latest:'none'},200002));assert.deepEqual(await events(),[]);
    // A prior push or the 60-second boundary starts a distinct event.
    await commit([...activityStatements(reaction,300000),query('UPDATE activity SET push_done=1'),...activityStatements({...reaction,latest:'pass'},300001)]);
    assert.equal((await events()).length,4);
    await commit(activityStatements({...reaction,latest:'interested'},360010));assert.equal((await events()).length,6);
    await commit([query('DELETE FROM activity')]);
    // Membership is read when the batch commits, including queued Scout results.
    const late=activityStatements({...base,actorId:null,recipientId:'two',kind:'scout_ready'},400000);
    await commit([query("DELETE FROM trip_members WHERE user_id='two'"),...late]);assert.deepEqual(await events(),[]);
    await commit([...activityStatements({...base,actorId:null,recipientId:'outsider',kind:'scout_ready'},400000)]);assert.deepEqual(await events(),[]);
    await commit([query("INSERT INTO trip_members VALUES('trip','outsider','editor')"),...activityStatements(base,400001)]);
    assert.deepEqual((await events()).map(r=>r.recipient_id),['one','outsider']);
    const before=await events();
    await assert.rejects(commit([query("UPDATE trips SET title='Must roll back' WHERE id='trip'"),...activityStatements({...base,kind:'edit'},400002),query("INSERT INTO trip_members VALUES('missing','one','editor')")]),/FOREIGN KEY/);
    assert.deepEqual(await events(),before);assert.equal(await db.prepare("SELECT title FROM trips WHERE id='trip'").first('title'),'Original');
    // Simultaneous edits coalesce without dropping either recipient or leaving
    // the internal reaction-Undo marker outside a transaction.
    await Promise.all([commit(activityStatements({...base,kind:'edit',title:'First'},400003)),commit(activityStatements({...base,kind:'photo',title:'Second'},400003))]);
    rows=await events();assert.equal(rows.length,2);assert.ok(rows.every(r=>r.kind==='idea'));assert.equal(new Set(rows.map(r=>r.updated_at)).size,2);
    assert.equal(await db.prepare("SELECT count(*) n FROM activity WHERE kind LIKE '__wanderlust%'").first('n'),0);
  }finally{local.close();if(prior===undefined)Reflect.deleteProperty(globalThis,context);else Reflect.set(globalThis,context,prior);await runtime.dispose();}
});
