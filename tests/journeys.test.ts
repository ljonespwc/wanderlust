import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {jobUrl,tripUrl,readPlanView,readIdeaBoard,writeIdeaBoard,matchesIdeaShow,reviewableScoutJob,scoutHistory,scoutHistoryStatus,passedCandidateIdea,ideaDetailResearch} from '../src/lib/journeys';
import {activityLink} from '../src/lib/companion-types';
import {db,closeDb,now} from '../src/lib/db';
import {appState,mutate} from '../src/lib/store';
import type {Job,Candidate,Idea} from '../src/lib/types';

function detailCandidate(overrides:Partial<Candidate>):Candidate{return {id:'candidate',job_id:'check',trip_id:'trip',title:'A stop',category:'activity',url:'',location:'',reason:'',details:{},sources:[],gaps:'',status:'pending',idea_id:null,target_idea_id:'idea',evidence_date:'2026-11-12',position:1,...overrides};}

test('detail research distinguishes attempts, reviewable results, and saved practical facts',()=>{
 const idea={id:'idea',enriched:0,details:{}},job={id:'check',kind:'extract',selected_ids:['idea'],status:'queued',created_at:'2026-11-12'} as Job;
 const candidate=detailCandidate({details:{openingHours:'10–6'}});
 assert.equal(ideaDetailResearch(idea,{jobs:[],candidates:[]}).status,'fill');
 for(const status of ['queued','researching'] as const)assert.equal(ideaDetailResearch(idea,{jobs:[{...job,status}],candidates:[]}).status,'finding');
 for(const status of ['failed','cancelled','ready'] as const)assert.equal(ideaDetailResearch(idea,{jobs:[{...job,status}],candidates:[]}).status,'fill');
 const ready={...job,status:'ready' as const};
 assert.equal(ideaDetailResearch(idea,{jobs:[ready],candidates:[candidate]}).reviewJob?.id,'check');
 assert.equal(ideaDetailResearch(idea,{jobs:[ready],candidates:[{...candidate,status:'dismissed'}]}).status,'fill');
 assert.equal(ideaDetailResearch(idea,{jobs:[ready],candidates:[{...candidate,details:{_photoId:'photo',evidenceNotes:'Unconfirmed',evidenceDate:'2026-11-12'}}]}).status,'fill');
 const saved={...idea,enriched:1,details:{openingHours:'10–6',evidenceDate:'2026-11-12'}};
 const accepted={...candidate,status:'accepted' as const,idea_id:idea.id};
 assert.equal(ideaDetailResearch(saved,{jobs:[ready],candidates:[accepted]}).status,'saved');
 assert.equal(ideaDetailResearch(saved,{jobs:[ready],candidates:[accepted]}).checkedAt,'2026-11-12');
 assert.equal(ideaDetailResearch({...saved,details:{evidenceDate:'2026-11-12'}},{jobs:[ready],candidates:[accepted]}).status,'fill');
});

test('a refresh retains saved details and current status even when an earlier check is opened',()=>{
 const idea={id:'idea',enriched:1,details:{duration:'One hour',evidenceDate:'2026-11-10'}};
 const old={id:'old',kind:'extract',selected_ids:['idea'],status:'ready',created_at:'2026-11-10'} as Job;
 const recent={...old,id:'recent',status:'researching' as const,created_at:'2026-11-12'};
 const oldCandidate=detailCandidate({job_id:'old',idea_id:'idea',status:'accepted',details:{duration:'One hour'}});
 assert.equal(ideaDetailResearch(idea,{jobs:[old,recent],candidates:[oldCandidate]}).activeJob?.id,'recent');
 const failed=ideaDetailResearch(idea,{jobs:[old,{...recent,status:'failed'}],candidates:[oldCandidate]});
 assert.equal(failed.status,'saved');assert.equal(failed.checkedAt,'2026-11-10');
 const nextCandidate={...oldCandidate,job_id:'recent',idea_id:null,status:'pending' as const,details:{duration:'Two hours'}};
 assert.equal(ideaDetailResearch(idea,{jobs:[old,{...recent,status:'ready'}],candidates:[oldCandidate,nextCandidate]}).status,'review');
 assert.equal(ideaDetailResearch(idea,{jobs:[old,{...recent,status:'ready'}],candidates:[oldCandidate,nextCandidate]}).reviewJob?.id,'recent');
 assert.equal(ideaDetailResearch(idea,{jobs:[old],candidates:[oldCandidate]}).status,'saved');
});

test('saving a Scout suggestion is distinct from completing its practical detail research',()=>{
 const idea={id:'idea',enriched:0,details:{duration:'One hour',evidenceDate:'2026-11-12'}};
 const accepted=detailCandidate({idea_id:'idea',status:'accepted',details:{duration:'One hour'}});
 assert.equal(ideaDetailResearch(idea,{jobs:[],candidates:[accepted]}).status,'fill');
 assert.equal(ideaDetailResearch({...idea,enriched:1},{jobs:[],candidates:[accepted]}).status,'saved');
 assert.equal(ideaDetailResearch(idea,{jobs:[],candidates:[]}).status,'fill');
 assert.equal(ideaDetailResearch({...idea,enriched:1,details:{_photoId:'photo',photoCredit:'A photographer',evidenceNotes:'No hours confirmed'}},{jobs:[],candidates:[]}).status,'fill');
 assert.equal(ideaDetailResearch({...idea,enriched:1,details:{partySize:'2 adults',evidenceDate:'2026-11-12'}},{jobs:[],candidates:[]}).status,'fill');
});

test('Scout history keeps searches with honest result counts; detail checks and day drafts stay in their own pages',()=>{
 const job={id:'search',kind:'research',status:'ready',trip_id:'trip',selected_ids:[]} as unknown as Job;
 assert.deepEqual(scoutHistory([job,{...job,id:'details',kind:'extract'},{...job,id:'draft',kind:'day'}]),[job]);
 const idea={id:'passed',reactions:[{response:'pass'}]} as Idea;
 const candidates=[{id:'one',job_id:'search',status:'accepted',idea_id:'passed'},{id:'two',job_id:'search',status:'dismissed'},{id:'three',job_id:'search',status:'pending'},{id:'four',job_id:'search',status:'accepted',idea_id:'active'}] as Candidate[];
 assert.equal(passedCandidateIdea(candidates[0],[idea]),idea);
 assert.equal(scoutHistoryStatus(job,{ideas:[idea],candidates}),'1 to explore · 1 saved · 2 passed');
 assert.equal(scoutHistoryStatus(job,{ideas:[idea],candidates:candidates.slice(0,2)}),'2 passed');
 assert.equal(new URL(jobUrl(scoutHistory([job])[0]),'https://example.com').searchParams.has('idea'),false);
});

test('Scout review shortcut opens the newest unreviewed results, never the search form or detail checks',()=>{
 const makeJob=(id:string,date:string):Job=>({id,trip_id:'trip',kind:'research',status:'ready',created_at:date,selected_ids:[],sources:[],brief:'Shop ideas',summary:'',error:'',trip_revision:1});
 const old=makeJob('old','2026-11-10'),recent=makeJob('recent','2026-11-11'),extract={...makeJob('details','2026-11-12'),kind:'extract'},queued={...makeJob('queued','2026-11-13'),status:'queued' as const},plan={...makeJob('plan','2026-11-14'),kind:'day',planning:{day_id:null,title:'Day',date:null,version:1}};
 const makeCandidate=(job_id:string):Candidate=>({id:job_id,job_id,trip_id:'trip',title:'A shop',category:'food',url:'',location:'',reason:'',details:{},sources:[],gaps:'',status:'pending',idea_id:null,target_idea_id:null,evidence_date:'',position:0});
 const state={jobs:[old,queued,recent,extract,plan],candidates:[old,recent,extract,queued,plan].map(j=>makeCandidate(j.id))};
 assert.equal(reviewableScoutJob(state)?.id,'recent');
 assert.equal(new URL(jobUrl(reviewableScoutJob(state)!), 'https://example.com').searchParams.get('job'),'recent');
 state.candidates.find(c=>c.id==='recent')!.status='accepted';assert.equal(reviewableScoutJob(state)?.id,'old');
 state.candidates.find(c=>c.id==='old')!.status='dismissed';assert.equal(reviewableScoutJob(state),undefined);
});

test('either person’s Pass hides the idea from active filters and remains recoverable',()=>{
 const idea={reactions:[{idea_id:'idea',user_id:'l',response:'love' as const,must_do:1},{idea_id:'idea',user_id:'t',response:'pass' as const,must_do:0}]};
 for(const show of ['all','favourites','interested','must','both','person:l'])assert.equal(matchesIdeaShow(idea,show),false);
 assert.equal(matchesIdeaShow(idea,'passed'),true);
 assert.equal(readIdeaBoard(new URLSearchParams('show=passed')).favourite,'passed');
 idea.reactions.pop();
 assert.equal(matchesIdeaShow(idea,'all'),true);assert.equal(matchesIdeaShow(idea,'favourites'),true);assert.equal(matchesIdeaShow(idea,'passed'),false);
});

test('Interested includes any explicit Interested response while respecting the shared Pass veto',()=>{
 const idea:Pick<Idea,'reactions'>={reactions:[]};
 assert.equal(matchesIdeaShow(idea,'interested'),false);
 idea.reactions.push({idea_id:'idea',user_id:'l',response:null,must_do:1});
 assert.equal(matchesIdeaShow(idea,'interested'),false);
 idea.reactions[0].response='love';
 assert.equal(matchesIdeaShow(idea,'interested'),false);
 idea.reactions.push({idea_id:'idea',user_id:'t',response:'interested',must_do:0});
 assert.equal(matchesIdeaShow(idea,'interested'),true);
 assert.equal(matchesIdeaShow(idea,'favourites'),true);
 idea.reactions[0].response='pass';
 assert.equal(matchesIdeaShow(idea,'interested'),false);
 idea.reactions[0].response=null;
 assert.equal(matchesIdeaShow(idea,'interested'),true);
 idea.reactions[1].response=null;
 assert.equal(matchesIdeaShow(idea,'interested'),false);
});

test('Interested survives reload and history restoration with category, search, and an open idea',()=>{
 const board={filter:'hike',favourite:'interested',search:'canyon',mapView:false};
 const p=writeIdeaBoard(new URLSearchParams('trip=palm-springs&view=ideas&idea=canyon'),board);
 assert.equal(p.get('show'),'interested');assert.equal(p.get('idea'),'canyon');
 assert.deepEqual(readIdeaBoard(new URLSearchParams(p.toString())),board);
 assert.deepEqual(readIdeaBoard(new URLSearchParams('trip=palm-springs&view=ideas'),board),board);
});

test('former Favourites links reopen filtered Ideas and retain an opened idea',()=>{
 const p=new URLSearchParams('trip=portugal&view=favourites&idea=porto');
 const board=readIdeaBoard(p);writeIdeaBoard(p,board);
 assert.equal(p.get('view'),'ideas');assert.equal(p.get('show'),'favourites');assert.equal(p.get('idea'),'porto');
 assert.deepEqual(readIdeaBoard(p),board);
 assert.equal(tripUrl('portugal','favourites'),tripUrl('portugal','ideas',{show:'favourites'}));
 const legacy=readIdeaBoard(new URLSearchParams('view=favourites'),{favourite:'tina',filter:'food',search:'Porto'});
 assert.equal(legacy.favourite,'favourites');assert.equal(legacy.filter,'all');assert.equal(legacy.search,'Porto');
});

test('Plan history restores open days, the idea preview, and sidebar filters only in the same account and trip view',()=>{
 const scope=JSON.stringify(['lance','portugal',null]);
 const saved={scope,openDays:['day-1','day-3'],expandedId:'river-walk',search:'river',category:'activity'};
 assert.deepEqual(readPlanView(scope,saved),{openDays:['day-1','day-3'],expandedId:'river-walk',search:'river',category:'activity'});
 const empty={openDays:[],expandedId:null,search:'',category:'all'};
 for(const other of [JSON.stringify(['tina','portugal',null]),JSON.stringify(['lance','japan',null]),JSON.stringify(['lance','portugal','day-1'])])assert.deepEqual(readPlanView(other,saved),empty);
 assert.deepEqual(readPlanView(scope),empty);
 assert.deepEqual(readPlanView(scope,{scope,openDays:[],expandedId:null,search:'',category:'all'}),empty);
});
test('older or incomplete Plan history safely restores supported presentation fields',()=>{
 const scope='plan';
 assert.deepEqual(readPlanView(scope,{scope,openDays:['day-1','day-1'],category:'retired'}),{openDays:['day-1'],expandedId:null,search:'',category:'all'});
 assert.deepEqual(readPlanView(scope,{scope,category:'flight'}),{openDays:[],expandedId:null,search:'',category:'all'});
});
test('combined Ideas filters survive reload, detail links, and history restoration',()=>{
 const board={filter:'food',favourite:'favourites',search:'lunch & wine',mapView:true};
 const p=writeIdeaBoard(new URLSearchParams('trip=portugal&view=ideas&idea=lunch'),board);
 assert.equal(p.get('idea'),'lunch');assert.equal(p.get('trip'),'portugal');assert.equal(p.get('view'),'ideas');
 assert.deepEqual(readIdeaBoard(new URLSearchParams(p.toString())),board);
 assert.deepEqual(readIdeaBoard(new URLSearchParams('trip=portugal&view=ideas'),board),board);
 const explicit=readIdeaBoard(new URLSearchParams('view=ideas&show=both&type=hike&q=river&map=0'),board);
 assert.deepEqual(explicit,{filter:'hike',favourite:'favourites',search:'river',mapView:false});
});
test('retired personal and consensus selections open Loved from links or saved history',()=>{
 for(const favourite of ['both','person:lance','person:tina']){
  assert.equal(readIdeaBoard(new URLSearchParams({show:favourite})).favourite,'favourites');
  assert.equal(readIdeaBoard(new URLSearchParams(),{favourite}).favourite,'favourites');
 }
});
test('clearing Ideas filters removes stale URL state without changing the trip',()=>{
 const p=new URLSearchParams('trip=portugal&view=ideas&show=must&type=food&q=lunch&map=1');
 const clear={filter:'all',favourite:'all',search:'',mapView:false};writeIdeaBoard(p,clear);
 assert.equal(p.toString(),'trip=portugal&view=ideas');assert.deepEqual(readIdeaBoard(p),clear);
 assert.deepEqual(readIdeaBoard(new URLSearchParams('type=invalid&show=invalid')),clear);
});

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
test('saving all Scout details enriches the existing idea without duplicating it or replacing personal context',()=>{
 const t=String(act('createTrip',{title:'Portugal'}).tripId),idea=String(act('createIdea',{trip_id:t,title:'Our port shop',category:'activity',location:'Porto',note:'Pick a bottle for dinner.',details:{duration:'One hour',personalTip:'Go after lunch'}}).ideaId);
 const original=appState(person,t).ideas.find(i=>i.id===idea)!;
 const j=String(act('createJob',{trip_id:t,kind:'extract',brief:'Check its details',selected_ids:[idea]}).jobId),c=randomUUID();
 const details={duration:'30–60 minutes',address:'A shop in Porto',phone:'+351 000 000 000',openingHours:'Published hours; check holidays.'},sources=[{title:'Shop website',url:'https://example.com/shop'}];
 db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(j);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,details,sources,gaps,evidence_date,position,target_idea_id,target_revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(c,j,t,'Scout’s proposed title','activity','A specialist shop',JSON.stringify(details),JSON.stringify(sources),'Holiday hours unconfirmed.',now(),1,idea,original.revision);
 const data={id:c,target_revision:original.revision,title:original.title,details};
 assert.equal(act('acceptCandidate',data).ideaId,idea);
 assert.equal(act('acceptCandidate',data).ideaId,idea);
 const state=appState(person,t),saved=state.ideas.find(i=>i.id===idea)!;
 assert.equal(state.ideas.length,1);assert.equal(saved.title,original.title);assert.equal(saved.note,original.note);assert.equal(saved.location,original.location);
 for(const [key,value] of Object.entries(details))assert.equal(saved.details[key],value);
 assert.equal(saved.details.personalTip,'Go after lunch');assert.equal(saved.details.evidenceNotes,'Holiday hours unconfirmed.');assert.deepEqual(saved.sources,sources);
 assert.equal(saved.revision,original.revision+1);assert.equal(state.candidates.find(i=>i.id===c)?.status,'accepted');
 assert.equal(ideaDetailResearch(saved,state).status,'saved');
 db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run('journey-tina','Tina','tina@test.invalid',Date.now(),Date.now());
 db().prepare("INSERT INTO trip_members VALUES (?,?,'editor')").run(t,'journey-tina');
 const tinaState=appState({id:'journey-tina',name:'Tina'},t);
 assert.equal(ideaDetailResearch(tinaState.ideas.find(i=>i.id===idea)!,tinaState).status,'saved');
});
test('editing a suggestion saves the explanation and location without losing AI attribution',()=>{
 const t=String(act('createTrip',{title:'Palm Springs'}).tripId);
 const j=String(act('createJob',{trip_id:t,kind:'research',brief:'Find a condo'}).jobId),c=randomUUID();
 db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(j);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,location,reason,details,sources,evidence_date,position) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(c,j,t,'A condo','stay','Old area','Old reason','{}','[]',now(),1);
 const saved=String(act('acceptCandidate',{id:c,same_subject:true,title:'Our condo option',location:'Racquet Club',note:'A kitchen for breakfast.'}).ideaId);
 const idea=appState(person,t).ideas.find(i=>i.id===saved)!;
 assert.equal(idea.title,'Our condo option');assert.equal(idea.location,'Racquet Club');assert.equal(idea.note,'A kitchen for breakfast.');assert.equal(idea.origin,'ai');
 assert.deepEqual(idea.reactions,[]);
 assert.equal(act('acceptCandidate',{id:c,note:'A second click must not overwrite the saved idea.'}).ideaId,saved);
 assert.equal(appState(person,t).ideas.find(i=>i.id===saved)?.note,'A kitchen for breakfast.');
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
