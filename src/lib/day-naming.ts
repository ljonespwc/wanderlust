import {dayName} from './day-order';
import {validLocalTime} from './bookings';
import type {Day,DayItem,Idea,Details} from './types';

export type NamingIdea=Pick<Idea,'id'|'title'|'category'|'location'>&{details?:Details|string};
type NamingDay=Pick<Day,'id'|'title'|'date'>;
type Flight={origin:string;destination:string;departure:string;arrival:string};
export type DayNamingContext={position:'first'|'last'|'only'|'middle';date:string|null;journey:Flight|null};
function flight(idea:NamingIdea):Flight|undefined{
  if(idea.category!=='flight')return;
  const d=typeof idea.details==='string'?JSON.parse(idea.details):idea.details||{};
  const airport=(key:string)=>/^[A-Z]{3}$/.test(String(d[key]))?String(d[key]):'';
  const time=(key:string)=>validLocalTime(String(d[key]))?String(d[key]):'';
  return {origin:airport('origin'),destination:airport('destination'),departure:time('departure'),arrival:time('arrival')};
}
// Route continuity, not database IDs or wall-clock times in different zones,
// determines connecting-leg order. Ambiguous/disconnected routes stay unknown.
export function flightJourney(ideas:NamingIdea[]):Flight|null{
  const legs=[...new Map(ideas.filter(i=>i.category==='flight').map(i=>[i.id,flight(i)!])).values()];
  if(!legs.length||legs.some(f=>!f.origin||!f.destination))return null;
  const starts=legs.filter(f=>!legs.some(other=>other.destination===f.origin));
  if(starts.length!==1)return null;
  const ordered=[starts[0]];
  while(ordered.length<legs.length){
    const next=legs.filter(f=>!ordered.includes(f)&&f.origin===ordered.at(-1)!.destination);
    if(next.length!==1)return null;
    ordered.push(next[0]);
  }
  const first=ordered[0],last=ordered.at(-1)!;
  return {origin:first.origin,destination:last.destination,departure:first.departure,arrival:last.arrival};
}
// These labels describe saved transport facts; they never invoke Scout or use
// a cached model-written name. Ordinary days remain blank until named by a user.
export function dayNamingContext(dayId:string,days:NamingDay[],items:Pick<DayItem,'day_id'|'idea_id'>[],ideas:NamingIdea[]):DayNamingContext|undefined{
  const day=days.find(d=>d.id===dayId);if(!day)return;
  const ids=new Set(items.filter(i=>i.day_id===dayId).map(i=>i.idea_id));
  const current=ideas.filter(i=>ids.has(i.id)&&i.category==='flight');
  if(!current.length)return;
  const index=days.indexOf(day),position=days.length===1?'only':index===0?'first':index===days.length-1?'last':'middle';
  return {position,date:day.date,journey:flightJourney(current)};
}
export function journeyDayName(context?:DayNamingContext){
  if(!context?.date||!context.journey||!['first','last'].includes(context.position))return '';
  const {journey,date,position}=context;
  if(position==='first'&&journey.arrival.slice(0,10)===date)return 'Arrival day';
  if(journey.departure.slice(0,10)===date)return 'Departure day';
  return '';
}
export function withDayNames<T extends NamingDay>(days:T[],items:Pick<DayItem,'day_id'|'idea_id'>[],ideas:NamingIdea[]):(T&{auto_title:string})[]{
  return days.map(day=>({...day,auto_title:dayName(day)?'':journeyDayName(dayNamingContext(day.id,days,items,ideas))}));
}
