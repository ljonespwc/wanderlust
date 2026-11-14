import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID,createECDH,randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as webpush from 'web-push';
import { db,closeDb } from '../src/lib/db';
import { appState,mutate,getIdea } from '../src/lib/store';
import { companionState,preferences,companionMutate,activityPage } from '../src/lib/companion';
import { isLoved,groupActivity,type Activity } from '../src/lib/companion-types';
import { saveSubscription,queuePendingPush,deliverPush,quietUntil,removeSessionSubscriptions,validateSubscription } from '../src/lib/push';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-companion-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.BETTER_AUTH_SECRET='isolated-companion-test-secret-never-used-live';
await import('../scripts/migrate');
const lance={id:'l',name:'Lance'},tina={id:'t',name:'Tina'};
test('the compact activity card groups Scout searches without merging trips or day drafts',()=>{
 const base:Activity={id:1,trip_id:'porto',trip_title:'Porto',actor_id:null,actor_name:null,kind:'scout_ready',entity_id:'search-one',title:'Lunch',detail:'',created_at:1,updated_at:1,read_at:null,media_id:null};
 const items=[base,{...base,id:2,entity_id:'search-two',title:'Dinner',created_at:100000},{...base,id:3,detail:'plan'},{...base,id:4,trip_id:'lisbon'}];
 const groups=groupActivity(items,true);assert.deepEqual(groups.map(g=>g.length),[2,1,1]);
 assert.equal(groupActivity(items).length,4);
});
for(const u of [lance,tina])db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(u.id,u.name,`${u.id}@test.invalid`,Date.now(),Date.now());
db().prepare("UPDATE user SET profile_group='original-household'").run();
await fs.writeFile(path.join(directory,'push-key.json'),JSON.stringify({...webpush.generateVAPIDKeys(),subject:'https://example.com'}));
function call(person:typeof lance,action:string,data:unknown){return mutate(person,{action,data})}
function setup(){
 db().prepare('DELETE FROM push_subscriptions').run();db().prepare('DELETE FROM activity').run();db().prepare('DELETE FROM companion_preferences').run();
 const trip=String(call(lance,'createTrip',{title:'Test journey'}).tripId);db().prepare('DELETE FROM activity').run();
 for(const u of [lance,tina])companionMutate(u,'preferences',{...preferences(u.id),quietStart:'00:00',quietEnd:'00:00'});
 return trip;
}
function idea(trip:string,title='A possibility'){return String(call(lance,'createIdea',{trip_id:trip,title,category:'activity'}).ideaId)}
function subscribe(user=tina){
 const session=randomUUID();db().prepare('INSERT INTO session(id,token,userId,expiresAt,createdAt,updatedAt) VALUES(?,?,?,?,?,?)').run(session,randomUUID(),user.id,Date.now()+86_400_000,Date.now(),Date.now());
 const ecdh=createECDH('prime256v1');ecdh.generateKeys();const sub={endpoint:`https://fcm.googleapis.com/fcm/send/${randomUUID()}`,keys:{p256dh:ecdh.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
 return {id:saveSubscription(user.id,session,sub),session,sub};
}
function pending(){return db().prepare('SELECT * FROM push_deliveries WHERE done=0').all() as {id:string;activity_ids:string;available_at:number;attempts:number}[]}
const success=async()=>({statusCode:201,body:'',headers:{}});

test('Loved includes only explicit Love; the shared star never invents agreement',()=>{
 const t=setup(),i=idea(t);call(lance,'priority',{idea_id:i,enabled:true});let value=appState(lance,t).ideas[0];
 assert.equal(isLoved(value),false);assert.equal(isLoved(value,'l'),false);assert.equal(isLoved(value,'both',[lance,tina]),false);assert.equal(value.reactions[0].response,null);
 call(lance,'reaction',{idea_id:i,response:'love'});value=appState(lance,t).ideas[0];assert.equal(isLoved(value),true);assert.equal(isLoved(value,'t'),false);
 call(tina,'reaction',{idea_id:i,response:'pass'});value=appState(lance,t).ideas[0];assert.equal(isLoved(value),false);assert.equal(value.reactions.find(r=>r.user_id===lance.id)?.must_do,1);
 call(tina,'reaction',{idea_id:i,response:null});assert.equal(isLoved(appState(lance,t).ideas[0]),true);
 call(lance,'reaction',{idea_id:i,response:'interested'});value=appState(lance,t).ideas[0];assert.equal(isLoved(value),false);
});
test('a failed activity write rolls back the contribution; no orphan event or idea',()=>{
 const t=setup();const count=db().prepare('SELECT count(*) n FROM ideas').get();
 db().exec("CREATE TEMP TRIGGER fail_activity BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'test activity failure'); END");
 assert.throws(()=>idea(t),/test activity failure/);db().exec('DROP TRIGGER fail_activity');assert.deepEqual(db().prepare('SELECT count(*) n FROM ideas').get(),count);assert.equal(companionState(tina.id).activity.length,0);
});
test('activity is personal, no-op saves stay quiet, rapid reaction undo retracts its event',()=>{
 const t=setup(),i=idea(t);assert.equal(companionState(lance.id).activity.length,0);assert.equal(companionState(tina.id).activity.length,1);
 const saved=getIdea(i);call(lance,'editIdea',{...saved,details:{},booked:false});assert.equal(companionState(tina.id).activity.length,1);
 call(tina,'reaction',{idea_id:i,response:'love',must_do:true});assert.equal(companionState(lance.id).activity.length,1);
 call(tina,'reaction',{idea_id:i,response:null,must_do:false});assert.equal(companionState(lance.id).activity.length,0);
});
test('dismissal and reading persist per person; stale reads cannot clear a newer update',()=>{
 const t=setup(),i=idea(t);const original=companionState(tina.id).activity[0];
 companionMutate(tina,'dismissActivity',{tripId:t,through:original.updated_at});assert.equal(preferences(tina.id).dismissedCards[t],original.updated_at);assert.equal(companionState(tina.id).unread,1);assert.equal(preferences(lance.id).dismissedCards[t],undefined);
 call(lance,'editIdea',{...getIdea(i),title:'Changed title',details:{},booked:false});const changed=companionState(tina.id).activity[0];assert.ok(changed.updated_at>original.updated_at);
 companionMutate(tina,'readActivity',{items:[{id:original.id,version:original.updated_at}]});assert.equal(companionState(tina.id).unread,1);
 companionMutate(lance,'readActivity',{items:[{id:changed.id,version:changed.updated_at}]});assert.equal(companionState(tina.id).unread,1);
 companionMutate(tina,'readActivity',{items:[{id:changed.id,version:changed.updated_at}]});assert.equal(companionState(tina.id).unread,0);
});
test('ten ideas create one durable device delivery, with a generic private payload',async()=>{
 const t=setup();subscribe();for(let n=0;n<10;n++)idea(t,`Secret place ${n}`);
 const stamp=Date.now()+61_000;queuePendingPush(stamp);assert.equal(pending().length,1);assert.equal(JSON.parse(pending()[0].activity_ids).length,10);
 let sent=0;await deliverPush(async(s,p,o)=>{sent++;assert.ok(!String(p).includes('Secret place'));const request=webpush.generateRequestDetails(s,String(p),o);assert.ok(request.body);return success()},stamp);
 assert.equal(sent,1);await deliverPush(async()=>{throw new Error('Duplicate send')},stamp+1000);assert.equal(pending().length,0);
});
test('enabling push does not send historical activity; read, muted and disabled categories stay quiet',async()=>{
 const t=setup();idea(t,'Before enabling');subscribe();queuePendingPush(Date.now()+61_000);assert.equal(pending().length,0);
 const i=idea(t,'Read already');const a=companionState(tina.id).activity.find(a=>a.entity_id===i)!;companionMutate(tina,'readActivity',{items:[{id:a.id,version:a.updated_at}]});queuePendingPush(Date.now()+61_000);assert.equal(pending().length,0);
 companionMutate(tina,'preferences',{...preferences(tina.id),mutedTrips:[t]});idea(t,'Muted');queuePendingPush(Date.now()+61_000);assert.equal(pending().length,0);
 companionMutate(tina,'preferences',{...preferences(tina.id),mutedTrips:[],categories:[]});idea(t,'Category disabled');queuePendingPush(Date.now()+61_000);assert.equal(pending().length,0);
});
test('quiet hours hold events and create one catch-up; repeated worker passes do not duplicate it',()=>{
 const t=setup();subscribe();companionMutate(tina,'preferences',{...preferences(tina.id),timezone:'UTC',quietStart:'22:00',quietEnd:'08:00'});
 const late=Date.UTC(2027,0,1,23);idea(t,'One');idea(t,'Two');db().prepare('UPDATE activity SET created_at=?,updated_at=?').run(late-70_000,late-70_000);
 queuePendingPush(late);assert.equal(pending().length,0);assert.equal(quietUntil(preferences(tina.id),late),Date.UTC(2027,0,2,8));
 queuePendingPush(Date.UTC(2027,0,2,8));assert.equal(pending().length,1);queuePendingPush(Date.UTC(2027,0,2,8));assert.equal(pending().length,1);
});
test('retry uses the same delivery tag, and a read before retry suppresses the stale alert',async()=>{
 const t=setup();subscribe();const i=idea(t);const stamp=Date.now()+61_000;queuePendingPush(stamp);
 let topic:string|undefined;await deliverPush(async(_s,_p,o)=>{topic=o?.topic;throw Object.assign(new Error('Test outage'),{statusCode:503})},stamp);const due=pending()[0];assert.equal(due.attempts,1);
 await deliverPush(async(_s,_p,o)=>{assert.equal(o?.topic,topic);return success()},due.available_at+1);assert.equal(pending().length,0);
 call(lance,'comment',{idea_id:i,body:'A thought'});queuePendingPush(stamp+120_000);const a=companionState(tina.id).activity.find(a=>a.kind==='comment')!;companionMutate(tina,'readActivity',{items:[{id:a.id,version:a.updated_at}]});await deliverPush(async()=>{throw new Error('Should suppress read')},stamp+120_000);assert.equal(pending().length,0);
});
test('sign-out and expired subscriptions remove pending deliveries; provider expiry is pruned',async()=>{
 const t=setup(),s=subscribe();idea(t);const stamp=Date.now()+61_000;queuePendingPush(stamp);assert.equal(pending().length,1);removeSessionSubscriptions(s.session);assert.equal(pending().length,0);
 const expired=subscribe();db().prepare('UPDATE session SET expiresAt=? WHERE id=?').run(Date.now()-1,expired.session);idea(t);queuePendingPush(stamp);assert.equal(pending().length,0);
 subscribe();idea(t);queuePendingPush(stamp);await deliverPush(async()=>{throw Object.assign(new Error('Gone'),{statusCode:410})},stamp);assert.equal(pending().length,0);assert.equal((db().prepare('SELECT count(*) n FROM push_subscriptions').get() as {n:number}).n,0);
});
test('untrusted push endpoints cannot make the server fetch private or arbitrary URLs',()=>{
 const s=subscribe().sub;for(const endpoint of ['http://127.0.0.1','https://localhost','https://web.push.apple.com.attacker.invalid/send','https://fcm.googleapis.com:7100/send','https://u:p@fcm.googleapis.com/send'])assert.throws(()=>validateSubscription({...s,endpoint}));
});
test('welcome and hint dismissal stay personal without inventing contributions',()=>{
 const t=setup();companionMutate(lance,'guide',{mode:'done',travelStyleAsked:true,reactionsSeen:true,planSeen:true,scoutSeen:true,added:true,reacted:true});
 const guide=preferences(lance.id).guide;
 assert.equal(guide.mode,'done');assert.equal(guide.reactionsSeen,true);assert.equal(guide.planSeen,true);assert.equal(guide.scoutSeen,true);
 assert.equal(guide.added,false);assert.equal(guide.reacted,false);
 assert.equal(preferences(tina.id).guide.mode,'new');assert.equal(preferences(tina.id).guide.travelStyleAsked,false);assert.equal(preferences(tina.id).guide.reactionsSeen,false);
 idea(t);assert.equal(preferences(lance.id).guide.added,true);assert.equal(preferences(tina.id).guide.added,false);
 companionMutate(lance,'guide',{mode:'active'});assert.equal(preferences(lance.id).guide.mode,'active');assert.equal(preferences(lance.id).guide.planSeen,true);
});
test('older guide records keep their progress and receive the new hint default',()=>{
 setup();companionMutate(lance,'guide',{mode:'paused',step:2,travelStyleAsked:true});
 const previous=preferences(lance.id).guide;const {reactionsSeen,...legacy}=previous;assert.equal(reactionsSeen,false);
 db().prepare('UPDATE companion_preferences SET guide=? WHERE user_id=?').run(JSON.stringify(legacy),lance.id);
 assert.deepEqual(preferences(lance.id).guide,previous);
});
test('older activity remains reachable and mark-all-read respects its captured cutoff',()=>{
 const t=setup(),i=idea(t);db().prepare('DELETE FROM activity').run();
 for(let n=0;n<205;n++)call(lance,'comment',{idea_id:i,body:`Temporary thought ${n}`});
 const first=companionState(tina.id);assert.equal(first.activity.length,200);assert.equal(first.activityMore,true);
 const older=activityPage(tina.id,first.activity[first.activity.length-1].updated_at);assert.equal(older.items.length,5);assert.equal(older.hasMore,false);
 const through=first.activity[0].updated_at;call(lance,'comment',{idea_id:i,body:'After the cutoff'});companionMutate(tina,'readActivity',{through});assert.equal(companionState(tina.id).unread,1);
});
test('a private backup includes the notification signing key needed for recovery',async()=>{
 const destination=path.join(directory,'snapshot');execFileSync(process.execPath,['--import','tsx','scripts/backup.ts',destination],{cwd:process.cwd(),env:process.env,stdio:'pipe'});
 assert.equal(await fs.readFile(path.join(destination,'push-key.json'),'utf8'),await fs.readFile(path.join(directory,'push-key.json'),'utf8'));
 assert.equal(JSON.parse(await fs.readFile(path.join(destination,'manifest.json'),'utf8')).pushKeyIncluded,true);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
