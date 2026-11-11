import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {jobUrl,tripUrl} from '../src/lib/journeys';
import {activityLink} from '../src/lib/companion-types';
import {db,closeDb,now} from '../src/lib/db';
import {appState,mutate} from '../src/lib/store';
import type {Job} from '../src/lib/types';

test('research links reopen the task that produced them',()=>{
 const base={id:'job',trip_id:'trip',kind:'research',selected_ids:[]} as Pick<Job,'id'|'trip_id'|'kind'|'selected_ids'|'planning'|'dining'>;
 assert.equal(jobUrl(base),tripUrl('trip','scout',{job:'job'}));
 assert.equal(jobUrl({...base,kind:'extract',selected_ids:['idea']}),tripUrl('trip','ideas',{idea:'idea',job:'job'}));
 assert.equal(jobUrl({...base,dining:{area:'Porto',idea_id:'idea'}}),tripUrl('trip','ideas',{job:'job'}));
 assert.equal(jobUrl({...base,dining:{area:'Porto',day_id:'day'}}),tripUrl('trip','plan',{job:'job'}));
 const planning={day_id:null,title:'A day',date:null,version:1};
 assert.equal(jobUrl({...base,kind:'day',planning}),tripUrl('trip','plan',{day:'new',job:'job'}));
 assert.equal(jobUrl({...base,kind:'day',planning:{...planning,day_id:'day'}}),tripUrl('trip','plan',{day:'day',job:'job'}));
 assert.equal(jobUrl({...base,kind:'day',planning:{...planning,applied_day_id:'saved'}}),tripUrl('trip','plan',{day:'saved',job:'job'}));
 for(const kind of ['scout_ready','scout_failed'] as const){const url=new URL(activityLink({id:1,trip_id:'trip',kind,entity_id:'job',detail:''}),'https://example.com');assert.equal(url.searchParams.get('job'),'job');assert.equal(url.searchParams.has('idea'),false);}
});

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-journeys-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.GEMINI_API_KEY='isolated-no-network';
process.env.BETTER_AUTH_SECRET='isolated-journeys-secret-never-live';
await import('../scripts/migrate');
const person={id:'journey-lance',name:'Lance'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(person.id,person.name,'journey@test.invalid',Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(person,{action,data});
test('restaurant research keeps its idea and day context and rejects a foreign anchor',()=>{
 const t=String(act('createTrip',{title:'Portugal'}).tripId),other=String(act('createTrip',{title:'Elsewhere'}).tripId);
 const idea=String(act('createIdea',{trip_id:t,title:'A river walk',category:'activity',location:'Porto'}).ideaId),foreign=String(act('createIdea',{trip_id:other,title:'Wrong trip',category:'activity'}).ideaId);
 const day=String(act('addDay',{trip_id:t,title:'Porto',date:null}).dayId);
 const j=String(act('createJob',{trip_id:t,kind:'research',brief:'Lunch near the river',selected_ids:[idea],dining:{area:'Ribeira',idea_id:idea,day_id:day}}).jobId);
 const result=appState(person,t).jobs.find(jj=>jj.id===j)!;assert.deepEqual(result.selected_ids,[idea]);assert.deepEqual(result.dining,{area:'Ribeira',idea_id:idea,day_id:day});
 assert.throws(()=>act('createJob',{trip_id:t,kind:'research',brief:'Lunch',dining:{area:'Porto',idea_id:foreign}}),/idea from this trip/);
 act('cancelJob',{id:j});act('retryJob',{id:j});assert.deepEqual(appState(person,t).jobs.find(jj=>jj.id===j)?.dining,result.dining);
});
test('selective detail review keeps the human title, unchecked details and stale-edit protection',()=>{
 const t=String(act('createTrip',{title:'Portugal'}).tripId),idea=String(act('createIdea',{trip_id:t,title:'Our river walk',category:'activity',details:{duration:'All afternoon',reservation:'Our own note'}}).ideaId);
 const j=String(act('createJob',{trip_id:t,kind:'extract',brief:'Check its details',selected_ids:[idea]}).jobId),c=randomUUID();
 const original=appState(person,t).ideas.find(i=>i.id===idea)!;
 db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(j);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,details,sources,evidence_date,position,target_idea_id,target_revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(c,j,t,'An AI title','activity','From the source',JSON.stringify({duration:'Two hours',reservation:'AI suggestion'}),'[]',now(),1,idea,original.revision);
 act('acceptCandidate',{id:c,target_revision:original.revision,title:original.title,details:{duration:'Two hours'}});
 const after=appState(person,t).ideas.find(i=>i.id===idea)!;assert.equal(after.title,'Our river walk');assert.equal(after.details.duration,'Two hours');assert.equal(after.details.reservation,'Our own note');assert.equal(after.contributor_id,person.id);assert.equal(after.origin,'human');assert.deepEqual(after.reactions,[]);
 const stale=randomUUID();db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,details,sources,evidence_date,position,target_idea_id,target_revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(stale,j,t,'Stale title','activity','Old research','{}','[]',now(),2,idea,original.revision);
 assert.throws(()=>act('acceptCandidate',{id:stale,target_revision:after.revision,title:after.title,details:{duration:'Stale'}}),/changed/i);
 assert.equal(appState(person,t).ideas.find(i=>i.id===idea)?.details.duration,'Two hours');
});
test('editing a suggestion saves the explanation and location without losing AI attribution',()=>{
 const t=String(act('createTrip',{title:'Palm Springs'}).tripId);
 const j=String(act('createJob',{trip_id:t,kind:'research',brief:'Find a condo'}).jobId),c=randomUUID();
 db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(j);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,location,reason,details,sources,evidence_date,position) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(c,j,t,'A condo','stay','Old area','Old reason','{}','[]',now(),1);
 const saved=String(act('acceptCandidate',{id:c,title:'Our condo option',location:'Racquet Club',note:'A kitchen for breakfast.'}).ideaId);
 const idea=appState(person,t).ideas.find(i=>i.id===saved)!;
 assert.equal(idea.title,'Our condo option');assert.equal(idea.location,'Racquet Club');assert.equal(idea.note,'A kitchen for breakfast.');assert.equal(idea.origin,'ai');
 assert.deepEqual(idea.reactions,[]);
 assert.equal(act('acceptCandidate',{id:c,note:'A second click must not overwrite the saved idea.'}).ideaId,saved);
 assert.equal(appState(person,t).ideas.find(i=>i.id===saved)?.note,'A kitchen for breakfast.');
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
