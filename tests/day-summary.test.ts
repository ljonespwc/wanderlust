import {test} from 'node:test';
import assert from 'node:assert/strict';
import {daySummary} from '../src/lib/day-summary';
import {emptyTripPageOptions,projectTripPage,type PageIdea,type TripPageSource} from '../src/lib/trip-page-view';
import type {Category} from '../src/lib/types';

const idea=(id:string,category:Category):PageIdea=>({id,category,title:id,location:'',photo:null,facts:[],dates:''});
const ideas=[idea('walk','hike'),idea('lunch','food'),idea('dinner','food'),idea('out','flight'),idea('connection','flight'),idea('rail','train')];
const source:TripPageSource={title:'Trip',destination:'Portugal',dates:'Apr 2–3',cover:null,ideas,days:[
 {id:'first',title:'',date:'2027-04-02',items:ideas.map(i=>i.id)},
 {id:'second',title:'Quiet day',date:'2027-04-03',items:[]}
]};

test('day summaries count activities and travel separately, including connections and trains',()=>{
 const summary=daySummary(ideas);
 assert.equal(summary.stops,3);assert.equal(summary.travel,3);
 assert.deepEqual(summary.counts,{hike:1,food:2,flight:2,train:1});
 assert.deepEqual(daySummary([idea('rail','train')]),{stops:0,travel:1,counts:{train:1}});
 assert.deepEqual(daySummary([]),{stops:0,travel:0,counts:{}});
});
test('whole-plan summaries exclude hidden categories, repeated hidden items, and hidden days',()=>{
 const page=projectTripPage(source,{...emptyTripPageOptions(),excludedIdeas:['dinner','walk','connection'],excludedDays:['second']});
 assert.equal(page.days.length,1);
 assert.deepEqual(daySummary(page.days[0].ideas),{stops:1,travel:2,counts:{food:1,flight:1,train:1}});
 const hiddenDay=projectTripPage(source,{...emptyTripPageOptions(),excludedDays:['first']});
 assert.deepEqual(hiddenDay.days.map(d=>daySummary(d.ideas)),[{stops:0,travel:0,counts:{}}]);
});
test('selected-only summaries never infer hidden stops or travel from the original day',()=>{
 const page=projectTripPage(source,{...emptyTripPageOptions(),mode:'highlights',selectedIdeas:['lunch','rail']});
 assert.equal(page.days.length,1);assert.equal(page.days[0].title,'');
 assert.deepEqual(daySummary(page.days[0].ideas),{stops:1,travel:1,counts:{food:1,train:1}});
});
test('turning off flights and trains removes both travel indicators without changing stop totals',()=>{
 for(const mode of ['plan','highlights'] as const){
  const page=projectTripPage(source,{...emptyTripPageOptions(),mode,selectedIdeas:ideas.map(i=>i.id),includeFlights:false});
  assert.deepEqual(daySummary(page.days[0].ideas),{stops:3,travel:0,counts:{hike:1,food:2}});
 }
});
test('date and photo visibility do not change category counts or introduce a weekday source',()=>{
 const hidden=projectTripPage(source,{...emptyTripPageOptions(),showDates:false,showPhotos:false});
 assert.ok(hidden.days.every(d=>d.date===null));
 assert.deepEqual(daySummary(hidden.days[0].ideas),daySummary(ideas));
});
test('summaries reflect edits and moves without retaining counts from another day',()=>{
 const moved={...source,days:[{...source.days[0],items:['walk','out','connection']},{...source.days[1],items:['lunch','dinner','rail']}]};
 const page=projectTripPage(moved,emptyTripPageOptions());
 assert.deepEqual(page.days.map(d=>daySummary(d.ideas)),[
  {stops:1,travel:2,counts:{hike:1,flight:2}},
  {stops:2,travel:1,counts:{food:2,train:1}}
 ]);
 assert.deepEqual(daySummary(ideas.filter(i=>i.id!=='rail')), {stops:3,travel:2,counts:{hike:1,food:2,flight:2}});
});
