import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {db,closeDb} from '../src/lib/db';
import {insertAccount} from '../src/lib/accounts';
import {appState,mutate} from '../src/lib/store';
import {readAppState} from '../src/lib/cloudflare/app-state-reader';
import {appStateQueries} from '../src/lib/app-state-data';
import {databaseExport} from '../scripts/export-cloudflare';
import {emptyTravelStyle} from '../src/lib/travel-style';

test('D1 trip snapshots preserve Node state, ordering, photos, preferences and account isolation',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-d1-state-'));
  Object.assign(process.env,{WANDERLUST_DATA_DIR:directory,BETTER_AUTH_SECRET:'isolated-state-fixture-not-for-live',GEMINI_API_KEY:'fake-not-used',GOOGLE_MAPS_SERVER_KEY:'fake-not-used',GOOGLE_MAPS_BROWSER_KEY:'fake-not-used'});
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']}));
  const key=Symbol.for('__cloudflare-context__'),previous=Reflect.get(globalThis,key);
  try{
    await import('../scripts/migrate');
    const owner=insertAccount('Owner','owner@state.example.invalid','fixture-hash'),guest=insertAccount('Guest','guest@state.example.invalid','fixture-hash'),outsider=insertAccount('Outsider','outsider@state.example.invalid','fixture-hash');
    const act=(action:string,data:unknown)=>mutate(owner,{action,data});
    const trip=String(act('createTrip',{title:'Shared fixture'}).tripId),privateTrip=String(act('createTrip',{title:'Owner private'}).tripId);
    const guestTrip=String(mutate(guest,{action:'createTrip',data:{title:'Guest private'}}).tripId);
    db().prepare("INSERT INTO trip_members VALUES(?,?,'editor')").run(trip,guest.id);
    db().prepare("UPDATE trips SET created_at=CASE WHEN id=? THEN '2026-01-01' WHEN id=? THEN '2026-01-02' ELSE '2026-01-03' END").run(trip,privateTrip);
    const idea=String(act('createIdea',{trip_id:trip,title:'Museum',category:'activity',details:{_photoId:'preferred-photo'}}).ideaId);
    const passed=String(act('createIdea',{trip_id:trip,title:'Passed stop',category:'food'}).ideaId);
    const day=String(act('addDay',{trip_id:trip,title:'Calendar day',date:'2027-01-02'}).dayId);
    act('schedule',{idea_id:idea,day_id:day});act('schedule',{idea_id:passed,day_id:day});
    mutate(guest,{action:'reaction',data:{idea_id:passed,response:'pass'}});
    act('comment',{idea_id:idea,body:'A shared comment'});
    db().prepare("UPDATE user SET profile_group='original-household',image='https://external.example.invalid/avatar' WHERE id=?").run(owner.id);
    db().prepare('INSERT INTO app_settings VALUES(?,?)').run('shared-travel-style',JSON.stringify({...emptyTravelStyle(),dietary:'Legacy household preference'}));
    db().prepare('UPDATE app_settings SET value=? WHERE key=?').run(JSON.stringify({...emptyTravelStyle(),dietary:'Trip-specific preference',version:4}),'travel-style:trip:'+trip);
    for(const mediaId of ['other-photo','preferred-photo'])db().prepare("INSERT INTO media(id,trip_id,idea_id,filename,thumbnail,mime,alt,source_url,created_at) VALUES(?,?,?,?,'thumb.webp','image/webp','Fixture photo','https://source.example.invalid','now')").run(mediaId,trip,idea,mediaId+'.webp');
    db().prepare("INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,trip_revision,context,status,selected_ids,created_at,updated_at) VALUES('fixture-job',?,?,'research','Fixture only',1,?,'ready',?,'now','now')").run(trip,owner.id,JSON.stringify({scout:{fixture:true},capture:{url:'https://source.example.invalid'}}),JSON.stringify([idea]));
    db().prepare("INSERT INTO ai_candidates(rowid,id,job_id,trip_id,title,category,url,reason,evidence_date,position) VALUES(42,'candidate','fixture-job',?,'Suggestion','activity','https://source.example.invalid','Fixture','now',0)").run(trip);
    db().prepare("INSERT INTO candidate_photos VALUES('candidate','preferred-photo','2026-01-01','ready','https://source.example.invalid',1)").run();
    for(let index=0;index<205;index++)db().prepare("INSERT INTO activity(trip_id,actor_id,recipient_id,kind,entity_id,title,created_at,updated_at) VALUES(?,?,?,'idea',?,'Fixture',?,?)").run(trip,owner.id,guest.id,idea,index,index);
    const snapshot=databaseExport(db()),cloud=await runtime.getD1Database('DB');
    await cloud.batch(snapshot.statements.map(sql=>cloud.prepare(sql)));Reflect.set(globalThis,key,{env:{DB:cloud}});
    for(const person of [owner,guest,outsider])assert.deepEqual(await readAppState(person),appState(person));
    for(const [person,selected] of [[owner,trip],[guest,trip],[owner,privateTrip],[guest,guestTrip]] as const)assert.deepEqual(await readAppState(person,selected),appState(person,selected));
    const shared=await readAppState(guest,trip);
    assert.equal(shared.canShare,false);assert.equal(shared.trip?.id,trip);assert.equal(shared.travelStyle.dietary,'Trip-specific preference');
    assert.equal(shared.ideas.find(i=>i.id===idea)!.media[0].id,'preferred-photo');
    assert.deepEqual(shared.dayItems.map(i=>i.idea_id),[idea]);
    assert.equal(shared.candidates[0].photo?.id,'preferred-photo');assert.equal(shared.candidates[0].photo_checked,true);
    assert.equal(shared.companion.activity.length,200);assert.equal(shared.companion.activityMore,true);assert.ok(shared.companion.unread>200);
    assert.equal(shared.people.find(p=>p.id===owner.id)!.image,null);
    assert.equal((await readAppState(owner)).travelStyle.dietary,'Legacy household preference');
    assert.ok(!(await readAppState(owner)).trips.some(t=>t.id===guestTrip));
    await assert.rejects(readAppState(guest,privateTrip),{status:404});await assert.rejects(readAppState(outsider,trip),{status:404});
    // Unauthorized trip queries themselves return no content, before assembly.
    const queries=appStateQueries(outsider.id,trip);
    for(const name of ['people','trip','media','reactions','ideas','comments','days','dayItems','jobs','candidates','style']){
      const q=queries[name];assert.deepEqual((await cloud.prepare(q.sql).bind(...q.values).all()).results,[],name);
    }
    await cloud.prepare('DELETE FROM trip_members WHERE trip_id=? AND user_id=?').bind(trip,guest.id).run();
    await assert.rejects(readAppState(guest,trip),{status:404});
    const revoked=await readAppState(guest);assert.deepEqual(revoked.trips.map(t=>t.id),[guestTrip]);assert.equal(revoked.companion.unread,0);assert.deepEqual(revoked.companion.activity,[]);
  }finally{
    if(previous===undefined)Reflect.deleteProperty(globalThis,key);else Reflect.set(globalThis,key,previous);
    closeDb();await runtime.dispose();await fs.rm(directory,{recursive:true,force:true});
  }
});
