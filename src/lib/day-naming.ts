import {createHash} from 'node:crypto';
import {dayName,dayContentsLabel} from './day-order';
import type {Day,DayItem,Idea} from './types';

export type NamingIdea=Pick<Idea,'id'|'title'|'category'|'location'>;
export type CachedDayName={day_id:string;fingerprint:string;title:string};
// Order, dates, photos and personal notes do not change a summary.
export function namingInput(ideas:NamingIdea[]){
  return [...new Map(ideas.map(i=>[i.id,i])).values()].sort((a,b)=>a.id.localeCompare(b.id)).map(i=>({title:i.title,category:i.category,location:i.location}));
}
export function nameFingerprint(ideas:NamingIdea[]){
  return createHash('sha256').update(JSON.stringify(namingInput(ideas))).digest('hex');
}
export function resolvedDayName(day:Pick<Day,'title'|'date'>,ideas:NamingIdea[],cache:CachedDayName[]){
  if(dayName(day)||!ideas.length)return '';
  if(ideas.length===1)return ideas[0].title;
  return cache.find(c=>c.fingerprint===nameFingerprint(ideas))?.title||dayContentsLabel(ideas);
}
export function withDayNames<T extends Pick<Day,'id'|'title'|'date'>>(days:T[],items:Pick<DayItem,'day_id'|'idea_id'>[],ideas:NamingIdea[],cache:CachedDayName[]):(T&{auto_title:string})[]{
  const byId=new Map(ideas.map(i=>[i.id,i])),byDay=new Map<string,NamingIdea[]>(),names=new Map<string,CachedDayName[]>();
  for(const item of items){const idea=byId.get(item.idea_id);if(idea)byDay.set(item.day_id,[...(byDay.get(item.day_id)||[]),idea]);}
  for(const name of cache)names.set(name.day_id,[...(names.get(name.day_id)||[]),name]);
  return days.map(day=>({...day,auto_title:resolvedDayName(day,byDay.get(day.id)||[],names.get(day.id)||[])}));
}
