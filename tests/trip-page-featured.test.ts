import {featuredDayStop as selectFeatured} from '../src/lib/day-summary';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectTripPage,emptyTripPageOptions,type PageIdea,type TripPageSource} from '../src/lib/trip-page-view';
import type {Category} from '../src/lib/types';

const idea=(id:string,category:Category,photo=true):PageIdea=>({id,title:id,category,location:'',facts:[],dates:'',photo:photo?{id:`photo-${id}`,credit:'',source:'',license:''}:null});
const lunch=idea('lunch','food'),hike=idea('hike','hike'),museum=idea('museum','activity'),train=idea('rail','train'),flight=idea('flight','flight');
const source:TripPageSource={title:'Trip',destination:'Desert',dates:'Jan 4',cover:null,ideas:[lunch,hike,museum,train,flight],days:[{id:'day',date:'2027-01-04',title:'A day out',items:['lunch','hike','museum','rail','flight']}]};

test('featured stop prefers a real activity photo without changing the planned order',()=>{
 const ordered=[lunch,hike,museum];
 assert.deepEqual(featuredDayStop(ordered),{featured:hike,moreStops:2});
 assert.deepEqual(ordered.map(i=>i.id),['lunch','hike','museum']);
});
test('food-only days use the first available restaurant photo; no-photo days still have a title',()=>{
 const noPhoto=idea('walk','hike',false);
 assert.deepEqual(featuredDayStop([noPhoto,lunch]),{featured:lunch,moreStops:1});
 assert.deepEqual(featuredDayStop([lunch,idea('dinner','food')]),{featured:lunch,moreStops:1});
 assert.deepEqual(featuredDayStop([noPhoto,idea('museum','activity',false)]),{featured:noPhoto,moreStops:1});
});
test('empty, single-stop, and travel-only days never manufacture extra stops or photos',()=>{
 assert.deepEqual(featuredDayStop([]),{featured:null,moreStops:0});
 assert.deepEqual(featuredDayStop([lunch]),{featured:lunch,moreStops:0});
 assert.deepEqual(featuredDayStop([flight,train]),{featured:null,moreStops:0});
 assert.deepEqual(featuredDayStop([flight,lunch,train]),{featured:lunch,moreStops:0});
});
test('busy days keep one highlight and count every remaining non-travel stop',()=>{
 const stops=Array.from({length:8},(_,i)=>idea(`stop-${i}`,'tour'));
 assert.deepEqual(featuredDayStop([...stops,train,flight]),{featured:stops[0],moreStops:7});
});
test('hidden ideas and photos cannot leak into the featured image, label or more count',()=>{
 const options={...emptyTripPageOptions(),showPhotos:true,excludedIdeas:['hike']};
 let day=projectTripPage(source,options).days[0];
 assert.equal(featuredDayStop(day.ideas).featured?.id,'museum');
 assert.equal(featuredDayStop(day.ideas).featured?.photo?.id,'photo-museum');
 assert.equal(featuredDayStop(day.ideas).moreStops,1);
 day=projectTripPage(source,{...options,mode:'highlights',selectedIdeas:['lunch','rail']}).days[0];
 assert.equal(featuredDayStop(day.ideas).featured?.id,'lunch');
 assert.equal(featuredDayStop(day.ideas).moreStops,0);
 day=projectTripPage(source,{...options,showPhotos:false}).days[0];
 assert.equal(featuredDayStop(day.ideas).featured?.photo,null);
 assert.equal(featuredDayStop(day.ideas).moreStops,1);
 assert.equal(projectTripPage(source,{...options,excludedDays:['day']}).days.length,0);
});

function featuredDayStop(ideas:readonly PageIdea[]){return selectFeatured(ideas,idea=>Boolean(idea.photo));}
