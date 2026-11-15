import type {Idea,Details,Day,DayItem,Trip} from './types';
const ordered=(value:unknown):unknown=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,ordered(v)])):value;
export const sameValue=(a:unknown,b:unknown)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
export function researchFacts(details:Details){return Object.fromEntries(Object.entries(details).filter(([key])=>!key.startsWith('_')&&!['photoCredit','evidenceDate'].includes(key)));}
export function proposalIdea(idea:Idea){return {title:idea.title,category:idea.category,url:idea.url,location:idea.location,note:idea.note,booked:idea.booked,details:researchFacts(idea.details)};}
export type PlanSnapshot={trip:Trip|null;ideas:Idea[];days:Day[];dayItems:DayItem[]};
export function planChanged(before:Partial<PlanSnapshot>,after:PlanSnapshot,dayId:string|null){
 if(!before.trip||!before.ideas||!before.days||!before.dayItems)return true;
 const value=(state:PlanSnapshot)=>({trip:{destination:state.trip?.destination,start_date:state.trip?.start_date,end_date:state.trip?.end_date},
  day:state.days.filter(d=>d.id===dayId).map(({id,title,date})=>({id,title,date})),
  ideas:state.ideas.map(i=>({id:i.id,...proposalIdea(i)})).sort((a,b)=>a.id.localeCompare(b.id)),
  items:[...state.dayItems].sort((a,b)=>a.id.localeCompare(b.id))});
 // New unscheduled ideas have not changed the existing proposal. New bookings
 // and changes to the ideas Scout worked from do need a review.
 const ids=new Set(before.ideas.map(i=>i.id));
 return !sameValue(value(before as PlanSnapshot),value({...after,ideas:after.ideas.filter(i=>ids.has(i.id)||i.booked)}));
}
