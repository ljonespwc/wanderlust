import {hasPriority} from './companion-types';
import {scoutArrangements,isScoutArrangement,type ScoutScope} from './scout';
import {travelContext} from './travel-style';
import {detailFields,type AppState,type Idea,type IdeaDraft,type Candidate,type Job,type Planning,type DayDraft,type Details} from './types';
import {activityTipLabels} from './activity-tips';
import {restaurantTipFields} from './restaurant-tips';
import type {Dining} from './place-types';

export type ResearchContext=AppState & {dismissed?:{title:string;url:string}[];parent?:Job&{candidates?:Candidate[]};planning?:Planning;refiningDraft?:DayDraft;dining?:Dining;previousRestaurants?:{title:string;location:string}[];capture?:IdeaDraft;scout?:ScoutScope};
const fields=new Set([...Object.values(detailFields).flat().map(([key])=>key),...Object.keys(activityTipLabels),
 'planTime','beforeBookedIdeaId','address','visitType','openingHours','phone','booking','tastings','cuisine','goodFor','price','amount_minor','currency','currency_digits','priceBasis','checkedAt','partySize','evidenceDate','evidenceNotes',
 'trainNumber','operator','flightNumber','airline','origin','destination','checkInDate','checkOutDate','checkInTime','checkOutTime','pickupLocation','dropoffLocation','pickupDate','dropoffDate','pickupTime','dropoffTime','route']);
export function researchDetails(details:Details):Details {
 const allowed=new Set([...fields,...restaurantTipFields(details).map(([key])=>key)]);
 return Object.fromEntries(Object.entries(details).filter(([key])=>allowed.has(key)));
}
// The stored job snapshot is also used for concurrency checks. Never send that
// whole snapshot to a model: select relevant fields explicitly at this boundary.
function ideaContext(i:Idea){
 const arrangement=isScoutArrangement(i);
 return {id:i.id,title:i.title,category:i.category,url:i.url,location:i.location,
  note:arrangement?undefined:i.note,details:arrangement?scoutArrangements([i],[])[0]?.details:researchDetails(i.details),
  booked:Boolean(i.booked),priority:hasPriority(i),reactions:i.reactions.map(({user_id,response})=>({user_id,response}))};
}
const draftContext=(d:DayDraft|undefined)=>d?{title:d.title,date:d.date,stops:d.stops.map(({idea_id,candidate_id,title,timing,same_subject})=>({idea_id,candidate_id,title,timing,same_subject}))}:undefined;
export function researchContext(context:ResearchContext,kind:string,selectedIds:string[],ideas:Idea[],detailCategory?:Idea['category']){
 const trip=context.trip,parent=context.parent,p=context.planning;
 return {
  scout:context.scout?{category:context.scout.category,area:context.scout.area,origin:context.scout.origin,near:context.scout.near}:undefined,selectedIdeaIds:selectedIds,
  backgroundArrangements:scoutArrangements(context.ideas,context.dayItems),
  savedIdeas:context.scout?context.ideas.map(({title,category,location,url})=>({title,category,location,url})):undefined,
  capture:context.capture?{title:context.capture.title,category:context.capture.category,url:context.capture.url,location:context.capture.location,note:context.capture.note,details:researchDetails(context.capture.details)}:undefined,
  travelStyle:travelContext(context.travelStyle,kind,Boolean(context.dining)||context.scout?.category==='food',detailCategory||context.scout?.category),
  previousRestaurants:context.dining?context.previousRestaurants?.map(({title,location})=>({title,location})):undefined,
  dining:context.dining?{area:context.dining.area,day_id:context.dining.day_id,idea_id:context.dining.idea_id,near:context.dining.near}:undefined,
  planning:p?{day_id:p.day_id,title:p.title,date:p.date,draft:draftContext(p.draft)}:undefined,refiningDraft:draftContext(context.refiningDraft),
  trip:trip?{title:trip.title,destination:trip.destination,description:trip.description,start_date:trip.start_date,end_date:trip.end_date}:null,
  people:context.people.map(({id,name})=>({id,name})),ideas:context.capture?[]:ideas.map(ideaContext),
  days:context.days.map(({id,title,date,position})=>({id,title,date,position})),dayItems:context.dayItems.map(({idea_id,day_id,timing,position})=>({idea_id,day_id,timing,position})),
  dismissed:context.dismissed?.map(({title,url})=>({title,url})),
  parent:parent?{kind:parent.kind,brief:parent.brief,summary:parent.summary,candidates:parent.candidates?.map(c=>({id:c.id,title:c.title,category:c.category,location:c.location,url:c.url,reason:c.reason,details:researchDetails(c.details),status:c.status,idea_id:c.idea_id,existing_idea_id:c.existing_idea_id}))}:undefined
 };
}
