import {createHash} from 'node:crypto';
import {dayName,dayContentsLabel} from './day-order';
import {validLocalTime} from './bookings';
import type {Day,DayItem,Idea,Details} from './types';

export type NamingIdea=Pick<Idea,'id'|'title'|'category'|'location'>&{details?:Details|string};
export type CachedDayName={day_id:string;fingerprint:string;title:string};
type NamingDay=Pick<Day,'id'|'title'|'date'>;
type Flight={origin:string;destination:string;departure:string;arrival:string};
export type DayNamingContext={position:'first'|'last'|'only'|'middle';date:string|null;tripDestination:string;journey:(Flight&{arrivalOnDay:boolean|null;returnsToStart:boolean})|null};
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
export function dayNamingContext(dayId:string,days:NamingDay[],items:Pick<DayItem,'day_id'|'idea_id'>[],ideas:NamingIdea[],tripDestination=''):DayNamingContext|undefined{
  const byId=new Map(ideas.map(i=>[i.id,i]));
  const onDay=(id:string)=>items.filter(i=>i.day_id===id).map(i=>byId.get(i.idea_id)).filter((i):i is NamingIdea=>Boolean(i));
  const day=days.find(d=>d.id===dayId),current=onDay(dayId);
  if(!day||!current.some(i=>i.category==='flight'))return;
  const index=days.indexOf(day),position=days.length===1?'only':index===0?'first':index===days.length-1?'last':'middle';
  const route=flightJourney(current),firstFlightDay=days.find(d=>onDay(d.id).some(i=>i.category==='flight'));
  const firstRoute=firstFlightDay?flightJourney(onDay(firstFlightDay.id)):null;
  return {position,date:day.date,tripDestination,journey:route?{...route,arrivalOnDay:route.arrival&&day.date?route.arrival.slice(0,10)===day.date:null,returnsToStart:position==='last'&&firstFlightDay?.id!==dayId&&Boolean(firstRoute&&route.destination===firstRoute.origin)}:null};
}
// Only allowlisted journey facts reach the model; never booking references,
// passenger details, private notes or other arbitrary booking fields.
export function namingInput(ideas:NamingIdea[]){
  return [...new Map(ideas.map(i=>[i.id,i])).values()].sort((a,b)=>a.id.localeCompare(b.id)).map(i=>({title:i.title,category:i.category,location:i.location,...(i.category==='flight'?{flight:flight(i)}:{})}));
}
export function nameFingerprint(ideas:NamingIdea[],context?:DayNamingContext){
  const input=namingInput(ideas);
  return createHash('sha256').update(JSON.stringify(ideas.some(i=>i.category==='flight')?{version:2,ideas:input,context}:input)).digest('hex');
}
export function dayNamingFallback(ideas:NamingIdea[],context?:DayNamingContext){
  if(ideas.length&&ideas.every(i=>i.category==='flight')){
    if(context?.journey?.returnsToStart)return 'Heading home';
    if(context?.position==='last')return 'Departure day';
    if(context?.position==='first')return context.journey?.arrivalOnDay?'Arrival day':'On our way';
    return 'Travel day';
  }
  return dayContentsLabel(ideas);
}
export function resolvedDayName(day:Pick<Day,'title'|'date'>,ideas:NamingIdea[],cache:CachedDayName[],context?:DayNamingContext){
  if(dayName(day)||!ideas.length)return '';
  if(ideas.length===1&&ideas[0].category!=='flight')return ideas[0].title;
  return cache.find(c=>c.fingerprint===nameFingerprint(ideas,context))?.title||dayNamingFallback(ideas,context);
}
export function withDayNames<T extends NamingDay>(days:T[],items:Pick<DayItem,'day_id'|'idea_id'>[],ideas:NamingIdea[],cache:CachedDayName[],tripDestination=''):(T&{auto_title:string})[]{
  const byId=new Map(ideas.map(i=>[i.id,i])),byDay=new Map<string,NamingIdea[]>(),names=new Map<string,CachedDayName[]>();
  for(const item of items){const idea=byId.get(item.idea_id);if(idea)byDay.set(item.day_id,[...(byDay.get(item.day_id)||[]),idea]);}
  for(const name of cache)names.set(name.day_id,[...(names.get(name.day_id)||[]),name]);
  return days.map(day=>({...day,auto_title:resolvedDayName(day,byDay.get(day.id)||[],names.get(day.id)||[],dayNamingContext(day.id,days,items,ideas,tripDestination))}));
}
