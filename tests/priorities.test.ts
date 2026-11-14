import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {db,closeDb} from '../src/lib/db';
import {appState,mutate} from '../src/lib/store';
import {isLoved,hasPriority,prioritiesFirst,activityText} from '../src/lib/companion-types';
import {companionState} from '../src/lib/companion';
import {matchesIdeaShow} from '../src/lib/journeys';
import {scoutChoices} from '../src/lib/scout';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-priorities-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.BETTER_AUTH_SECRET='isolated-priorities-test-only';
await import('../scripts/migrate');
const people=[{id:'l',name:'Lance'},{id:'t',name:'Tina'},{id:'e',name:'Ethan'},{id:'o',name:'Outsider'}];
for(const p of people)db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(p.id,p.name,`${p.id}@test.invalid`,Date.now(),Date.now());
const [lance,tina,ethan,outsider]=people;
const call=(who:typeof lance,action:string,data:unknown)=>mutate(who,{action,data});
function setup(){const trip=String(call(lance,'createTrip',{title:'Shared priorities'}).tripId);for(const p of [tina,ethan])db().prepare("INSERT INTO trip_members(trip_id,user_id,role) VALUES(?,?,'editor')").run(trip,p.id);const idea=String(call(lance,'createIdea',{trip_id:trip,title:'A desert walk',category:'hike'}).ideaId);db().prepare('DELETE FROM activity').run();return {trip,idea};}
test('any member can set and clear one shared priority without altering any votes',()=>{
 const {trip,idea}=setup();call(lance,'reaction',{idea_id:idea,response:'love'});call(tina,'reaction',{idea_id:idea,response:'interested'});
 call(tina,'priority',{idea_id:idea,enabled:true});let value=appState(lance,trip).ideas[0];assert.equal(hasPriority(value),true);assert.equal(isLoved(value,'both',people.slice(0,3)),false);
 assert.equal(value.reactions.find(r=>r.user_id===tina.id)?.must_do,1);assert.equal(value.reactions.some(r=>r.user_id===ethan.id),false);
 const before=value.reactions.map(r=>[r.user_id,r.response]);const revision=appState(lance,trip).trip!.revision;
 call(ethan,'priority',{idea_id:idea,enabled:true});assert.equal(appState(lance,trip).trip!.revision,revision);
 call(ethan,'priority',{idea_id:idea,enabled:false});value=appState(lance,trip).ideas[0];assert.equal(hasPriority(value),false);assert.deepEqual(value.reactions.map(r=>[r.user_id,r.response]),before);
 call(tina,'reaction',{idea_id:idea,response:'love',must_do:true});assert.equal(hasPriority(appState(lance,trip).ideas[0]),false,'stale reaction payload cannot restore a cleared star');
 assert.throws(()=>call(outsider,'priority',{idea_id:idea,enabled:true}));
});
test('legacy stars are retained; clearing multiple stars emits one correctly attributed event per recipient',()=>{
 const {trip,idea}=setup();for(const p of [lance,tina])db().prepare('INSERT INTO reactions(idea_id,user_id,response,must_do) VALUES(?,?,?,1)').run(idea,p.id,p===lance?'love':'interested');
 assert.equal(hasPriority(appState(ethan,trip).ideas[0]),true);call(ethan,'priority',{idea_id:idea,enabled:false});
 assert.equal(appState(lance,trip).ideas[0].reactions.filter(r=>r.must_do).length,0);
 for(const p of [lance,tina]){const events=companionState(p.id).activity;assert.equal(events.length,1);assert.equal(events[0].actor_id,ethan.id);assert.equal(activityText(events[0]),'Ethan removed priority from A desert walk');}
 assert.equal(companionState(ethan.id).activity.length,0);
});
test('Pass remains a veto across all active filters, Scout, and Plan even for a loved priority',()=>{
 const {trip,idea}=setup();const day=String(call(lance,'addDay',{trip_id:trip,title:'A day'}).dayId);
 call(lance,'priority',{idea_id:idea,enabled:true});call(lance,'reaction',{idea_id:idea,response:'love'});call(lance,'schedule',{idea_id:idea,day_id:day});call(tina,'reaction',{idea_id:idea,response:'pass'});
 let state=appState(lance,trip),value=state.ideas[0];assert.equal(state.dayItems.length,0);assert.equal(hasPriority(value),true);
 for(const filter of ['all','favourites','must','both','person:l'])assert.equal(matchesIdeaShow(value,filter,people),false);
 assert.equal(matchesIdeaShow(value,'passed'),true);assert.deepEqual(scoutChoices(state.ideas,'all'),{loved:[],others:[]});
 assert.throws(()=>call(ethan,'priority',{idea_id:idea,enabled:true}),/passed/);assert.throws(()=>call(ethan,'schedule',{idea_id:idea,day_id:day}),/passed/);
 call(tina,'reaction',{idea_id:idea,response:null});state=appState(lance,trip);assert.equal(state.dayItems.length,1);assert.equal(state.dayItems[0].day_id,day);assert.equal(hasPriority(state.ideas[0]),true);
});
test('Loved and priorities remain distinct; sorting preserves relative order and the original list',()=>{
 const {trip,idea}=setup();call(lance,'priority',{idea_id:idea,enabled:true});const first=appState(lance,trip).ideas[0];
 assert.equal(matchesIdeaShow(first,'favourites'),false);assert.equal(matchesIdeaShow(first,'must'),true);assert.deepEqual(scoutChoices([first],'hike').others,[first]);
 const other={...first,id:'other',reactions:[]};const third={...first,id:'third'};const list=[other,first,third];assert.deepEqual(prioritiesFirst(list).map(i=>i.id),[idea,'third','other']);assert.deepEqual(list.map(i=>i.id),['other',idea,'third']);
 call(tina,'reaction',{idea_id:idea,response:'love'});assert.equal(isLoved(appState(lance,trip).ideas[0]),true);assert.equal(isLoved(appState(lance,trip).ideas[0],'both',people.slice(0,3)),false);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
