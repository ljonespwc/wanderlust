import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {db,closeDb} from '../src/lib/db';
import {appState,mutate,getTrip} from '../src/lib/store';
import {emptyTrain,trainTitle} from '../src/lib/bookings';
import {scoutChoices,scoutSelection,scoutArrangements} from '../src/lib/scout';
import {isMapIdea} from '../src/lib/place-types';
import {isTransportCategory} from '../src/lib/types';
import {tripPageSource} from '../src/lib/trip-pages';
import {emptyTripPageOptions,projectTripPage} from '../src/lib/trip-page-view';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-trains-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.BETTER_AUTH_SECRET='isolated-trains-test-secret-at-least-thirty-two';
await import('../scripts/migrate');
const user={id:'train-test-owner',name:'Planner'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(user.id,user.name,'train-test@example.invalid',Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(user,{action,data});
const trip=()=>String(act('createTrip',{title:'Train test',start_date:'2027-09-04',end_date:'2027-09-10'}).tripId);
const leg=()=>({...emptyTrain(),origin:'東京 / Tokyo',destination:'京都 / Kyoto',operator:'JR Central',trainNumber:'Nozomi 225',departure:'2027-09-04T09:12',arrival:'2027-09-04T11:25',confirmation:'SECRET-REF',carriage:'SECRET-CAR',seat:'SECRET-SEAT'});
const payload=(id:string)=>({trip_id:id,entry_id:randomUUID(),train:leg(),booked:true,add_to_plan:true,url:'https://example.com/SECRET-booking',note:'SECRET-note'});

test('trains save once onto existing dated days, with full booking details and chronological new days',()=>{
 const t=trip(),day=String(act('addDay',{trip_id:t,title:'Tokyo to Kyoto',date:'2027-09-04'}).dayId),p=payload(t);
 const first=act('saveTrain',p),retry=act('saveTrain',p),s=appState(user,t);
 assert.equal(first.ideaId,retry.ideaId);assert.equal(first.dayId,day);assert.equal(s.days.length,1);assert.equal(s.dayItems.length,1);
 assert.equal(s.dayItems[0].timing,'09:12');assert.equal(s.ideas[0].category,'train');assert.equal(s.ideas[0].booked,1);
 assert.equal(s.ideas[0].details.confirmation,'SECRET-REF');assert.equal(s.ideas[0].title,trainTitle(leg()));
 act('saveTrain',{...payload(t),train:{...leg(),departure:'2027-09-03T23:10',arrival:'2027-09-04T06:30'}});
 assert.deepEqual(appState(user,t).days.map(d=>d.date),['2027-09-03','2027-09-04']);
 assert.equal(appState(user,t).ideas.length,2);
 const longDestination='Very long international station name '.repeat(4).slice(0,120);
 const longTrain=act('saveTrain',{...payload(t),train:{...leg(),destination:longDestination,departure:'2027-09-06T09:12',arrival:'2027-09-06T11:25'}});
 assert.equal(appState(user,t).days[2].title.length,120);assert.equal(appState(user,t).ideas.find(i=>i.id===longTrain.ideaId)?.details.destination,longDestination);
});
test('unscheduled trains remain saved; editing a departure moves only that train and preserves other content',()=>{
 const t=trip(),p={...payload(t),add_to_plan:false,booked:false,train:{...leg(),departure:'',arrival:''}},result=act('saveTrain',p);
 let s=appState(user,t);assert.equal(s.days.length,0);assert.equal(s.ideas[0].booked,0);
 const i=s.ideas[0];act('editIdea',{...i,booked:true,details:{...i.details,...leg()},train_schedule:null});
 s=appState(user,t);assert.equal(s.days.length,1);const saved=s.ideas[0],item=s.dayItems[0];
 const walk=String(act('createIdea',{trip_id:t,title:'Walk after the train',category:'activity'}).ideaId);act('schedule',{idea_id:walk,day_id:item.day_id,timing:'Lunch'});
 const expected={day_id:item.day_id,timing:item.timing};
 act('editIdea',{...saved,booked:true,details:{...saved.details,departure:'2027-09-05T10:10',arrival:'2027-09-05T12:30'},train_schedule:expected});
 const after=appState(user,t),train=after.ideas.find(x=>x.id===result.ideaId)!;
 assert.equal(after.days.find(d=>d.id===after.dayItems.find(x=>x.idea_id===train.id)!.day_id)?.date,'2027-09-05');
 assert.equal(after.dayItems.find(x=>x.idea_id===walk)?.day_id,item.day_id);assert.equal(train.details.seat,'SECRET-SEAT');assert.equal(train.note,'SECRET-note');
 assert.throws(()=>act('editIdea',{...train,booked:true,details:{...train.details,departure:'2027-09-06T10:10',arrival:'2027-09-06T12:30'},train_schedule:expected}),/moved while/);
 assert.deepEqual(appState(user,t).days,after.days);assert.deepEqual(appState(user,t).ideas,after.ideas);
 assert.throws(()=>act('schedule',{idea_id:train.id,day_id:item.day_id,placement:{before_id:null,revision:getTrip(t).revision}}),/booking details/);
});
test('invalid train entries roll back, with blank optional arrival and non-Latin stations supported',()=>{
 const t=trip();
 for(const train of [{...leg(),origin:''},{...leg(),destination:'東京 / Tokyo'},{...leg(),departure:'2027-02-30T09:00'},{...leg(),arrival:'2027-09-04T25:00'},{...leg(),departure:''}]){
  assert.throws(()=>act('saveTrain',{...payload(t),train}));assert.equal(appState(user,t).ideas.length,0);assert.equal(appState(user,t).days.length,0);
 }
 act('saveTrain',{...payload(t),train:{...leg(),arrival:''}});assert.equal(appState(user,t).ideas[0].details.arrival,'');
});
test('trains are planning context rather than map pins or Scout inspiration; private booking data is excluded',async ()=>{
 const t=trip();act('saveTrain',payload(t));const s=appState(user,t),i=s.ideas[0];act('reaction',{idea_id:i.id,response:'love'});
 assert.equal(isTransportCategory(i.category),true);assert.equal(isMapIdea(i),false);assert.deepEqual(scoutChoices(s.ideas,'all'),{loved:[],others:[]});assert.deepEqual(scoutSelection(s.ideas,'all',[i.id]),[]);
 const context=scoutArrangements(s.ideas,s.dayItems);assert.equal(context[0].details.trainNumber,'Nozomi 225');assert.equal(context[0].details.departure,'2027-09-04T09:12');assert.equal(JSON.stringify(context).includes('SECRET'),false);
 const source=(await tripPageSource(t));assert.equal(JSON.stringify(source).includes('SECRET'),false);
 const visible=projectTripPage(source,emptyTripPageOptions());assert.equal(visible.days[0].ideas[0].train?.origin,'東京 / Tokyo');assert.equal(visible.days[0].ideas[0].train?.arrival,'2027-09-04T11:25');
 assert.equal(projectTripPage(source,{...emptyTripPageOptions(),includeFlights:false}).days[0].ideas.length,0);
 assert.equal(projectTripPage(source,{...emptyTripPageOptions(),excludedIdeas:[i.id]}).days[0].ideas.length,0);
});
test('the train category migration preserves existing ideas and every dependent record with FK enforcement restored',async()=>{
 const connection=new Database(':memory:');connection.pragma('foreign_keys=ON');
 connection.exec('CREATE TABLE user(id TEXT PRIMARY KEY)');connection.exec(await fs.readFile('migrations/001-initial.sql','utf8'));connection.exec(await fs.readFile('migrations/002-proposal-references.sql','utf8'));
 connection.exec(`INSERT INTO user VALUES ('u'); INSERT INTO trips(id,title,created_at,updated_at) VALUES('t','Trip','now','now');
 INSERT INTO ideas(id,trip_id,title,category,contributor_id,created_at,updated_at) VALUES('i','t','Keep me','flight','u','now','now');
 INSERT INTO trip_days VALUES('d','t','Day','2027-09-04',1);INSERT INTO day_items VALUES('di','d','i','09:00',1);
 INSERT INTO reactions VALUES('i','u','love',1);INSERT INTO comments VALUES('c','i','u','Keep my comment','now');
 INSERT INTO media VALUES('m','t','i','private.jpg','thumb.jpg','image/jpeg','','','now');
 INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,trip_revision,context,status,created_at,updated_at) VALUES('j','t','u','research','Saved research',1,'{}','ready','now','now');
 INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,idea_id,target_idea_id,existing_idea_id,evidence_date,position) VALUES('a','j','t','Candidate','flight','Saved','i','i','i','now',1);`);
 const tables=['ideas','media','comments','reactions','day_items','ai_candidates'],before=tables.map(t=>connection.prepare(`SELECT * FROM ${t}`).all());
 const sql=await fs.readFile('migrations/006-trains.sql','utf8');connection.pragma('foreign_keys=OFF');
 try{connection.transaction(()=>{connection.exec(sql);assert.deepEqual(connection.pragma('foreign_key_check'),[]);})();}finally{connection.pragma('foreign_keys=ON');}
 assert.deepEqual(tables.map(t=>connection.prepare(`SELECT * FROM ${t}`).all()),before);
 connection.prepare("UPDATE ideas SET category='train' WHERE id='i'").run();assert.throws(()=>connection.prepare("UPDATE ideas SET category='invalid' WHERE id='i'").run());
 assert.throws(()=>connection.prepare("DELETE FROM ideas WHERE id='i'").run(),/FOREIGN KEY/);connection.close();
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
