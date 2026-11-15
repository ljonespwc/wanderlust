import {randomUUID} from 'node:crypto';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {hashPassword} from 'better-auth/crypto';
import {db,closeDb,now} from '../src/lib/db';
import {auth} from '../src/lib/auth';
import {asUser,requireTrip} from '../src/lib/access';
import {insertAccount,createAccount} from '../src/lib/accounts';
import {appState,mutate} from '../src/lib/store';
import {saveImage} from '../src/lib/media';
import {saveAvatar} from '../src/lib/profile';
import {styleValues} from '../src/lib/travel-style';
import {inviteToTrip,invitationInfo,acceptInvitation,revokeInvitation,sharingState,removeMember} from '../src/lib/sharing';
import {companionState,recordActivity} from '../src/lib/companion';
import {GET as data,POST as write} from '../src/app/api/data/route';
import {GET as media} from '../src/app/api/media/[id]/route';
import {GET as avatar} from '../src/app/api/avatar/[id]/route';
import {POST as places} from '../src/app/api/places/route';
import {POST as photos} from '../src/app/api/photos/route';
import {POST as upload} from '../src/app/api/media/route';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-sharing-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-sharing-test-secret-at-least-thirty-two';
process.env.BETTER_AUTH_URL='http://localhost:3426';process.env.WANDERLUST_ORIGINS='http://localhost:3426';
process.env.GEMINI_API_KEY='test-only-no-network';
await import('../scripts/migrate');
const password='Isolated-sharing-password!',hash=await hashPassword(password);
const a=insertAccount('Alex','alex@example.invalid',hash),b=insertAccount('Blair','blair@example.invalid',hash),c=insertAccount('Casey','casey@example.invalid',hash);
const call=(user:typeof a,action:string,value:unknown)=>mutate(user,{action,data:value});
const trip=String(call(a,'createTrip',{title:'Alex private'}).tripId),other=String(call(a,'createTrip',{title:'Never shared'}).tripId),btrip=String(call(b,'createTrip',{title:'Blair private'}).tripId);
const idea=String(call(a,'createIdea',{trip_id:trip,title:'Secret trail',category:'hike'}).ideaId),day=String(call(a,'addDay',{trip_id:trip,title:'Private day'}).dayId);
const job=String(call(a,'createJob',{trip_id:trip,kind:'research',brief:'Private request'}).jobId);
db().prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,evidence_date,position) VALUES(?,?,?,'Private candidate','hike','Private reason',?,0)").run('private-candidate',job,trip,now());
const token=(url:string)=>new URLSearchParams(new URL(url).hash.slice(1)).get('token')!;
const request=(url:string,cookie:string,body?:unknown)=>new Request('http://localhost:3426'+url,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:'http://localhost:3426','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
async function login(email:string){const r=await auth().handler(request('/api/auth/sign-in/email','',{email,password}));assert.equal(r.status,200);return r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');}
const cookieA=await login('alex@example.invalid'),cookieB=await login('blair@example.invalid');

test('fresh accounts have independent trips, people, preferences and onboarding',async()=>{
 assert.deepEqual(appState(a).trips.map(t=>t.id).sort(),[trip,other].sort());assert.deepEqual(appState(b).trips.map(t=>t.id),[btrip]);
 assert.deepEqual(appState(c).people.map(p=>p.id),[c.id]);assert.equal(appState(c).trips.length,0);assert.equal(appState(c).travelStyle.updatedAt,null);assert.equal(appState(c).companion.preferences.guide.mode,'new');
 assert.equal(companionState(c.id).unread,0);
 const fresh=await createAccount('Fresh','fresh@example.invalid');assert.equal(appState(fresh.user).trips.length,0);
 await assert.rejects(createAccount('Again','fresh@example.invalid'),/already has an account/);
 const response=await data(request('/api/data',cookieB));assert.equal(response.status,200);assert.equal(JSON.stringify(await response.json()).includes('Secret trail'),false);
});
test('foreign IDs cannot read or mutate a trip or its nested content',async()=>{
 assert.equal((await data(request(`/api/data?trip=${trip}`,cookieB))).status,404);
 for(const [action,value] of [
  ['createIdea',{trip_id:trip,title:'Intrusion',category:'food'}],['reaction',{idea_id:idea,response:'pass',must_do:false}],
  ['comment',{idea_id:idea,body:'Intrusion'}],['addDay',{trip_id:trip,title:'Intrusion'}],['deleteDay',{id:day,revision:1}],
  ['reorderDays',{trip_id:trip,revision:1,day_ids:[day]}],
  ['createTripDays',{trip_id:trip,start_date:'2027-01-04',end_date:'2027-01-15'}],
  ['saveTrain',{trip_id:trip,entry_id:randomUUID(),train:{origin:'Tokyo',destination:'Kyoto'},booked:false,add_to_plan:false}],
  ['schedule',{idea_id:idea,day_id:null}],['cancelJob',{id:job}],['candidateStatus',{id:'private-candidate',status:'dismissed'}],
  ['acceptCandidate',{id:'private-candidate'}],['createJob',{trip_id:trip,kind:'research',brief:'Intrusion'}],
  ['saveTravelStyle',{version:0,...styleValues(appState(b).travelStyle),trip_id:trip}],['preview',{idea_id:idea}]
 ] as const){const r=await write(request('/api/data',cookieB,{action,data:value}));assert.equal(r.status,404,action);}
 assert.equal((await places(request('/api/places',cookieB,{action:'search',trip_id:trip,query:'Porto'}))).status,404);
 assert.equal((await photos(request('/api/photos',cookieB,{tripId:trip,kind:'trip',title:'Private place'}))).status,404);
});
test('photos and avatars require a real relationship, not merely sign-in',async()=>{
 const bytes=await sharp({create:{width:40,height:40,channels:3,background:'#5060ff'}}).png().toBuffer();
 const id=await saveImage(bytes,trip,idea,'Private photo'),image=await saveAvatar(a.id,bytes),aid=image.split('/').pop()!;
 assert.equal((await media(request(`/api/media/${id}`,cookieB),{params:Promise.resolve({id})})).status,404);
 assert.equal((await media(request(`/api/media/${id}`,cookieA),{params:Promise.resolve({id})})).status,200);
 assert.equal((await avatar(request(image,cookieB),{params:Promise.resolve({id:aid})})).status,404);
 const form=new FormData();form.set('trip_id',trip);form.set('file',new File([bytes],'private.png'));
 assert.equal((await upload(new Request('http://localhost:3426/api/media',{method:'POST',headers:{Cookie:cookieB,Origin:'http://localhost:3426'},body:form}))).status,404);
});
test('async request scopes cannot bleed into another account',async()=>{
 await Promise.all([asUser(a,async()=>{await new Promise(r=>setTimeout(r,10));requireTrip(trip);assert.throws(()=>requireTrip(btrip));}),asUser(b,async()=>{await new Promise(r=>setTimeout(r,2));requireTrip(btrip);assert.throws(()=>requireTrip(trip));})]);
});
test('existing account acceptance shares exactly one trip and never changes its password',async()=>{
 const before=db().prepare("SELECT password FROM account WHERE userId=? AND providerId='credential'").get(b.id);
 const t=token((await inviteToTrip(a,trip,'BLAIR@example.invalid')).url);assert.equal((await invitationInfo(t)).existing,true);
 await assert.rejects(acceptInvitation(t,{id:c.id,email:'casey@example.invalid'}),/Sign in/);
 const result=await acceptInvitation(t,{id:b.id,email:'blair@example.invalid'});assert.equal(result.tripId,trip);
 assert.deepEqual(db().prepare("SELECT password FROM account WHERE userId=? AND providerId='credential'").get(b.id),before);
 assert.deepEqual(appState(b).trips.map(t=>t.id).sort(),[trip,btrip].sort());assert.throws(()=>appState(b,other));
 assert.deepEqual(appState(b,trip).people.map(p=>p.id).sort(),[a.id,b.id].sort());
 await assert.rejects(inviteToTrip(b,trip,'casey@example.invalid'),/owner/);
 await assert.rejects(acceptInvitation(t,{id:b.id,email:'blair@example.invalid'}),/expired or been used/);
});
test('shared preferences and Scout context stay within the selected trip',()=>{
 const s=appState(b,trip).travelStyle;call(b,'saveTravelStyle',{version:s.version,...styleValues(s),dietary:'Shared trip vegetarian',trip_id:trip});
 assert.equal(appState(a,trip).travelStyle.dietary,'Shared trip vegetarian');assert.equal(appState(b,btrip).travelStyle.dietary,'');assert.equal(appState(a).travelStyle.dietary,'');
 const id=String(call(b,'createJob',{trip_id:trip,kind:'research',brief:'Lunch for this trip'}).jobId);
 const context=JSON.parse((db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(id) as {context:string}).context);
 assert.equal(context.travelStyle.dietary,'Shared trip vegetarian');assert.deepEqual(context.people.map((p:typeof a)=>p.id).sort(),[a.id,b.id].sort());
 assert.equal(companionState(c.id).unread,0);assert.ok(companionState(a.id).activity.some(a=>a.kind==='travel_style'));
});
test('new invitees create a private account and receive only the invited trip',async()=>{
 const t=token((await inviteToTrip(a,trip,'new@example.invalid')).url);
 assert.equal((await invitationInfo(t)).existing,false);
 await assert.rejects(acceptInvitation(t,{id:b.id,email:'blair@example.invalid'},{name:'New',password}),/Sign out/);
 const result=await acceptInvitation(t,null,{name:'New',password});assert.equal(result.created,true);
 const user=db().prepare('SELECT id,name FROM user WHERE email=?').get('new@example.invalid') as typeof a;
 assert.deepEqual(appState(user).trips.map(t=>t.id),[trip]);assert.equal(appState(user).travelStyle.updatedAt,null);
 const id=String(call(user,'createTrip',{title:'My own trip'}).tripId);assert.equal(appState(a).trips.some(t=>t.id===id),false);
});
test('revoked and expired invitations cannot be accepted; removing a member revokes all trip reads',async()=>{
 const revoked=token((await inviteToTrip(a,trip,'casey@example.invalid')).url);
 const invites=(await sharingState(a,trip)).invitations as {id:string}[];await revokeInvitation(a,trip,invites[0].id);
 await assert.rejects(acceptInvitation(revoked,{id:c.id,email:'casey@example.invalid'}),/expired/);
 const expired=token((await inviteToTrip(a,trip,'casey@example.invalid')).url);db().prepare("UPDATE trip_invitations SET expires_at='2000-01-01' WHERE email=?").run('casey@example.invalid');
 await assert.rejects(invitationInfo(expired),/expired/);
 call(a,'comment',{idea_id:idea,body:'Before removal'});assert.ok(companionState(b.id).activity.length);
 await removeMember(a,trip,b.id);assert.throws(()=>appState(b,trip));assert.equal(companionState(b.id).activity.some(a=>a.trip_id===trip),false);
 recordActivity({tripId:trip,actorId:null,recipientId:b.id,kind:'scout_ready',entityId:job,title:'Late result'});assert.equal(companionState(b.id).activity.some(a=>a.trip_id===trip),false);
 assert.equal((await data(request(`/api/data?trip=${trip}`,cookieB))).status,404);
 await assert.rejects(removeMember(a,trip,a.id),/owners/);
});
test('personal defaults seed a new trip without linking later edits',()=>{
 const s=appState(c).travelStyle;call(c,'saveTravelStyle',{version:s.version,...styleValues(s),hotelBudget:240});
 const id=String(call(c,'createTrip',{title:'Seeded trip'}).tripId);assert.equal(appState(c,id).travelStyle.hotelBudget,240);
 const v=appState(c,id).travelStyle;call(c,'saveTravelStyle',{version:v.version,...styleValues(v),hotelBudget:300,trip_id:id});assert.equal(appState(c).travelStyle.hotelBudget,240);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
