import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {db,closeDb,now} from '../src/lib/db';
import {mutate,appState} from '../src/lib/store';
import {detailUpdateFields,detailUpdatePreview} from '../src/lib/detail-review';
import type {Category,Details} from '../src/lib/types';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-detail-review-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-detail-review-test-secret';
process.env.GEMINI_API_KEY='isolated-test-only';
await import('../scripts/migrate');
const user={id:'detail-review-tester',name:'Tester'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(user.id,user.name,'detail-review@test.invalid',Date.now(),Date.now());
const call=(action:string,data:unknown)=>mutate(user,{action,data});
const trip=String(call('createTrip',{title:'Detail review test'}).tripId);
function fixture(category:Category,current:Details,proposed:Details,gaps=''){
 const idea=String(call('createIdea',{trip_id:trip,title:'Test place',category,details:current}).ideaId);
 const target=appState(user,trip).ideas.find(i=>i.id===idea)!;
 const job=String(call('createJob',{trip_id:trip,kind:'extract',brief:'Check the practical details.',selected_ids:[idea]}).jobId),id=randomUUID();
 db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(job);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,location,reason,details,sources,gaps,target_idea_id,target_revision,evidence_date,position) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,job,trip,target.title,category,'','','A description not repeated in the review.',JSON.stringify(proposed),'[]',gaps,idea,target.revision,now(),0);
 const candidate=appState(user,trip).candidates.find(c=>c.id===id)!;
 return {target,candidate,save:()=>{
  call('acceptCandidate',{id,target_revision:target.revision,title:target.title,details:detailUpdateFields(candidate)});
  return appState(user,trip).ideas.find(i=>i.id===idea)!;
 }};
}
test('the merged review retains omitted facts and preserves exact Scout wording until explicit save',()=>{
 const f=fixture('hike',{duration:'1.5 to 3 hours',distance:'Old distance',access:'Saved access note'},{_activityTipsVersion:'1',distance:'Andreas: ~1.2 mi loop; Palm: 2–3 mi out-and-back',price:12,currency:'USD',priceBasis:'per adult admission',preparationTips:'Bring at least 2 liters of water per person.'},'Future hours remain unconfirmed.');
 const before=structuredClone(f.target),proposal=structuredClone(f.candidate);
 const preview=detailUpdatePreview(f.target.details,f.candidate);
 assert.equal(preview.duration,'1.5 to 3 hours');assert.equal(preview.access,'Saved access note');
 assert.equal(preview.distance,f.candidate.details.distance);assert.equal(preview.price,12);assert.equal(preview.currency,'USD');assert.equal(preview.priceBasis,'per adult admission');
 assert.deepEqual(f.target,before);assert.deepEqual(f.candidate,proposal);
 assert.deepEqual(appState(user,trip).ideas.find(i=>i.id===f.target.id),before);
 assert.deepEqual(f.save().details,preview);
});
test('refresh review replaces old tips and uncertainty, retaining ordinary saved facts',()=>{
 const f=fixture('activity',{duration:'Two hours',_activityTipsVersion:'1',fitTips:'Old tip',evidenceNotes:'Old uncertainty'},{_activityTipsVersion:'1',timingTips:'The operator recommends the first tour.'});
 const preview=detailUpdatePreview(f.target.details,f.candidate);
 assert.equal(preview.duration,'Two hours');assert.equal(preview.fitTips,undefined);assert.equal(preview.evidenceNotes,'');
 assert.deepEqual(f.save().details,preview);
 const facts=fixture('tour',{duration:'Three hours',_activityTipsVersion:'1',fitTips:'Old tip'},{_activityTipsVersion:'1',address:'10 Test Road'});
 assert.deepEqual(facts.save().details,detailUpdatePreview(facts.target.details,facts.candidate));
});
test('restaurant tip review preserves Google facts and replaces only the saved tip set',()=>{
 const f=fixture('food',{address:'Original address',openingHours:'Original hours',_placeId:'existing-place',_restaurantTipsVersion:'1',menuTips:'Old menu tip'},{_restaurantTipsVersion:'1',reservationTips:'Book through the restaurant.',openingHours:'Unwanted replacement'},'Patio reservations are unconfirmed.');
 const preview=detailUpdatePreview(f.target.details,f.candidate);
 assert.equal(preview.openingHours,'Original hours');assert.equal(preview.address,'Original address');assert.equal(preview._placeId,'existing-place');assert.equal(preview.menuTips,undefined);
 assert.deepEqual(f.save().details,preview);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
