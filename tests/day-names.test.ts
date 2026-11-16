import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {db,closeDb} from '../src/lib/db';
import {mutate,appState} from '../src/lib/store';
import {dayDisplayName,dayLabel} from '../src/lib/day-order';
import {dayNamingContext,flightJourney,journeyDayName,type NamingIdea} from '../src/lib/day-naming';
import {projectTripPage,emptyTripPageOptions} from '../src/lib/trip-page-view';
import {tripPageSource} from '../src/lib/trip-pages';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-day-names-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-naming-test-secret-at-least-32-characters';
await import('../scripts/migrate');
const owner={id:'naming-owner',name:'Owner'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)').run(owner.id,owner.name,'naming@example.invalid');
const act=(action:string,data:unknown)=>mutate(owner,{action,data});
function fixture(title=''){
  const trip=String(act('createTrip',{title:'Day naming fixture'}).tripId);
  const day=String(act('addDay',{trip_id:trip,title,date:'2027-01-04'}).dayId);
  const second=String(act('addDay',{trip_id:trip,title:'',date:'2027-01-05'}).dayId);
  const idea=(title:string,category='activity')=>String(act('createIdea',{trip_id:trip,title,category,location:'Palm Springs'}).ideaId);
  const add=(id:string,target=day)=>act('schedule',{idea_id:id,day_id:target});
  const read=()=>appState(owner,trip);
  const label=(id=day)=>dayDisplayName(read().days.find(d=>d.id===id)!);
  const edit=(title:string)=>act('editDay',{id:day,title,date:'2027-01-04',revision:read().trip!.revision});
  return {trip,day,second,idea,add,read,label,edit};
}
test('ordinary days stay unnamed with zero, one or several stops, preserving manual names',()=>{
 const f=fixture();assert.equal(f.label(),'');assert.equal(dayLabel(f.read().days[0]),'Day 1');
 for(const [title,category] of [['FARM','food'],['Canyons','hike']]){f.add(f.idea(title,category));assert.equal(f.label(),'');}
 f.edit('Our anniversary');assert.equal(f.label(),'Our anniversary');
 f.edit('');assert.equal(f.label(),'');
 assert.equal((db().prepare("SELECT count(*) n FROM day_name_work WHERE day_id=?").get(f.day) as {n:number}).n,0);
});
test('old cached activity summaries never reappear after moving, undoing or sharing',async()=>{
 const f=fixture(),a=f.idea('Canyons'),b=f.idea('Private dinner');f.add(a);f.add(b);
 db().prepare('INSERT INTO day_name_cache(day_id,fingerprint,title,model,usage,created_at) VALUES(?,?,?,?,?,?)').run(f.day,'historical','Old private dinner summary','fixture','{}',0);
 assert.equal(f.label(),'');f.add(b,f.second);assert.equal(f.label(),'');assert.equal(f.label(f.second),'');f.add(b);assert.equal(f.label(),'');
 const source=await tripPageSource(f.trip);
 for(const excludedIdeas of [[],[b],[a,b]])assert.equal(projectTripPage(source,{...emptyTripPageOptions(),excludedIdeas}).days[0].title,'');
});
test('retirement migration removes naming triggers and pending work without touching manual titles',async()=>{
 const f=fixture('Our anniversary');
 db().prepare("INSERT INTO day_name_work(day_id,due_at,status) VALUES(?,0,'running')").run(f.day);
 await db().exec(await fs.readFile('migrations/011-retire-day-name-jobs.sql','utf8'));
 assert.equal((db().prepare("SELECT status FROM day_name_work WHERE day_id=?").get(f.day) as {status:string}).status,'done');
 assert.equal((db().prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'day_name_%'").get() as {n:number}).n,0);
 const before=f.read().trip!.revision;f.read();assert.equal(f.read().trip!.revision,before);assert.equal(f.label(),'Our anniversary');
});
test('deleting a day preserves ideas and rejects other users',()=>{
 const f=fixture();f.add(f.idea('Canyons'));f.add(f.idea('Lunch'));
 assert.throws(()=>mutate({id:'stranger',name:'Other'},{action:'schedule',data:{idea_id:f.read().ideas[0].id,day_id:f.second}}),/not found/);
 act('deleteDay',{id:f.day,revision:f.read().trip!.revision});assert.equal(f.read().ideas.length,2);
});

function journeyFixture(){
 const days=[{id:'first',title:'',date:'2027-01-04'},{id:'middle',title:'',date:'2027-01-08'},{id:'last',title:'',date:'2027-01-15'}];
 const leg=(id:string,origin:string,destination:string,departure:string,arrival:string):NamingIdea=>({id,title:'A saved flight',category:'flight',location:'',details:{origin,destination,departure,arrival,confirmation:'SECRET-confirmation',passenger:'SECRET-passenger'}});
 const ideas=[leg('z','YYJ','YYC','2027-01-04T06:00','2027-01-04T08:30'),leg('a','YYC','PSP','2027-01-04T11:35','2027-01-04T12:55'),leg('y','PSP','YVR','2027-01-15T12:25','2027-01-15T16:35'),leg('b','YVR','YYJ','2027-01-15T17:50','2027-01-15T18:30')];
 const items=ideas.map((i,index)=>({day_id:index<2?'first':'last',idea_id:i.id}));
 const context=(id:string)=>dayNamingContext(id,days,items,ideas)!;
 return {days,ideas,items,context,leg};
}
test('flight labels follow connecting legs and use plain arrival and departure wording',()=>{
 const f=journeyFixture(),out=f.context('first'),back=f.context('last');
 assert.equal(out.journey?.origin,'YYJ');assert.equal(out.journey?.destination,'PSP');
 assert.equal(back.journey?.origin,'PSP');assert.equal(back.journey?.destination,'YYJ');
 assert.equal(journeyDayName(out),'Arrival day');assert.equal(journeyDayName(back),'Departure day');
 assert.ok(!JSON.stringify(out).includes('SECRET'));
 assert.deepEqual(flightJourney([...f.ideas.slice(0,2)].reverse()),flightJourney(f.ideas.slice(0,2)));
});
test('overnight flights, incomplete routes, middle days and one-day trips do not invent arrival labels',()=>{
 const f=journeyFixture();f.ideas[1].details={origin:'YYC',destination:'PSP',departure:'2027-01-04T23:00',arrival:'2027-01-05T02:00'};
 assert.equal(journeyDayName(f.context('first')),'Departure day');
 f.items[0].day_id='middle';f.items[1].day_id='middle';assert.equal(journeyDayName(f.context('middle')),'');
 assert.equal(flightJourney([f.ideas[0],f.leg('disconnected','LAX','SFO','','')]),null);
 assert.equal(flightJourney([f.leg('missing','','PSP','','')]),null);
 assert.equal(flightJourney([f.leg('round1','YYJ','YVR','',''),f.leg('round2','YVR','YYJ','','')]),null);
 assert.equal(journeyDayName(dayNamingContext('middle',[f.days[1]],f.items,f.ideas)),'');
 assert.equal(journeyDayName({position:'first',date:'2027-01-04',journey:{origin:'YYJ',destination:'PSP',arrival:'',departure:''}}),'');
});
test('journey labels update directly from saved dates and manual titles still win',()=>{
 const f=fixture();
 const id=String(act('createIdea',{trip_id:f.trip,title:'A saved flight',category:'flight',details:{origin:'YYJ',destination:'PSP',departure:'2027-01-04T06:00',arrival:'2027-01-04T10:00',confirmation:'SECRET'}}).ideaId);f.add(id);
 assert.equal(f.label(),'Arrival day');
 db().prepare("UPDATE ideas SET details=json_set(details,'$.arrival','2027-01-05T10:00') WHERE id=?").run(id);assert.equal(f.label(),'Departure day');
 f.edit('Our holiday begins');assert.equal(f.label(),'Our holiday begins');
 f.edit('');assert.equal(f.label(),'Departure day');
 act('addDay',{trip_id:f.trip,title:'',date:'2027-01-03'});assert.equal(f.label(),'');
});
test('shared flight names cannot reuse context from hidden outward flights',()=>{
 const source={title:'Trip',destination:'Palm Springs',dates:'',cover:null,ideas:[{id:'out',title:'Hidden outward flight',category:'flight' as const,location:'',photo:null,facts:[],dates:''},{id:'back',title:'Visible return flight',category:'flight' as const,location:'',photo:null,facts:[],dates:''}],days:[{id:'first',date:'2027-01-04',title:'',items:['out'],auto_title:'Private outward destination'},{id:'last',date:'2027-01-15',title:'',items:['back'],auto_title:'Private context summary'}]};
 const page=projectTripPage(source,{...emptyTripPageOptions(),excludedDays:['first']});
 assert.equal(page.days[0].title,'');assert.ok(!JSON.stringify(page).includes('Private'));
});


after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
