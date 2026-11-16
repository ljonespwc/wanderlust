import {isTransportCategory,type Day,type DayItem,type Idea} from './types';
import {validDate} from './bookings';

// Calendar arithmetic uses UTC so daylight-saving changes cannot skip a date.
export function tripDayDates(start:string|null,end:string|null):string[]{
 if(!start||!end)return [];
 const first=Date.parse(start),last=Date.parse(end);
 if(!Number.isFinite(first)||!Number.isFinite(last)||last<first||new Date(first).toISOString().slice(0,10)!==start||new Date(last).toISOString().slice(0,10)!==end)return [];
 return Array.from({length:Math.round((last-first)/86400000)+1},(_,index)=>new Date(first+index*86400000).toISOString().slice(0,10));
}

export function calendarDayTitle(date:string):string{
 return new Intl.DateTimeFormat('en-CA',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(date));
}

// Older automatically created days stored the calendar label as their name.
// Treat that exact default as unnamed without rewriting saved custom titles.
export function dayName(day:Pick<Day,'title'|'date'>):string{
 return day.title&&day.date&&day.title===calendarDayTitle(day.date)?'':day.title;
}
export function dayDisplayName(day:Pick<Day,'title'|'date'|'auto_title'>):string{
  return dayName(day)||day.auto_title||'';
}
export function dayContentsLabel(ideas:{id:string;title:string}[]):string{
  if(ideas.length===1)return ideas[0].title;
  const short=(title:string)=>title.length>46?title.slice(0,43).trimEnd()+'…':title;
  return [...ideas].sort((a,b)=>a.id.localeCompare(b.id)).slice(0,2).map(i=>short(i.title)).join(' & ');
}
export function dayLabel(day:Pick<Day,'title'|'date'|'auto_title'>&{position?:number},position=day.position):string{
  return dayDisplayName(day)||(position?`Day ${position}`:'Untitled day');
}
export function duplicateDayDates(days:Pick<Day,'id'|'date'>[]):Set<string>{
 const counts=new Map<string,number>();
 for(const day of days)if(day.date)counts.set(day.date,(counts.get(day.date)||0)+1);
 return new Set(days.filter(day=>day.date&&(counts.get(day.date)||0)>1).map(day=>day.id));
}
export function missingDaysLabel(dates:string[]):string{
 if(!dates.length)return '';
 if(dates.length>2)return `${dates.length} days to add`;
 const format=new Intl.DateTimeFormat('en-CA',{month:'short',day:'numeric',timeZone:'UTC'});
 return `${dates.map(date=>format.format(new Date(date))).join(' and ')} to add`;
}

// Explicit date edits reposition that day. Sorting preserves each day's date;
// dragging uses cascadeDayDates below to move plans through calendar slots.
export function positionDatedDay(days:Day[],day:Day):Day[]{
 const previous=days.find(d=>d.id===day.id);
 if(previous&&previous.date===day.date)return days.map(d=>d.id===day.id?day:d);
 if(!day.date)return previous?days.map(d=>d.id===day.id?day:d):[...days,day];
 const rest=days.filter(d=>d.id!==day.id);
 let index=rest.findIndex(d=>d.date&&d.date>day.date!);
 if(index<0){
  const last=rest.findLastIndex(d=>d.date);
  index=last<0?rest.length:last+1;
 }
 return [...rest.slice(0,index),day,...rest.slice(index)];
}

export function sortDatedDays(days:Day[]):Day[]{
 const dated=days.filter(d=>d.date).sort((a,b)=>a.date!.localeCompare(b.date!));
 let index=0;
 return days.map(day=>day.date?dated[index++]:day);
}

export function conflictingDayDates(days:Day[]):Set<string>{
 const conflicts=new Set<string>();
 let previous:Day|undefined;
 for(const day of days){
  if(!day.date)continue;
  if(previous?.date&&previous.date>day.date){conflicts.add(previous.id);conflicts.add(day.id);}
  previous=day;
 }
 return conflicts;
}

export function moveDayBefore(ids:string[],id:string,beforeId:string|null):string[]{
 if(id===beforeId)return ids;
 const rest=ids.filter(value=>value!==id);
 const index=beforeId?rest.indexOf(beforeId):rest.length;
 if(!ids.includes(id)||index<0)return ids;
 return [...rest.slice(0,index),id,...rest.slice(index)];
}

// Call with active ideas only. A stay anchors its boundaries, not every night.
export function fixedBookingDays(days:Day[],items:DayItem[],ideas:Pick<Idea,'id'|'category'|'booked'|'details'>[]):Set<string>{
 const fixedIdeas=new Set<string>(),dates=new Set<string>();
 for(const idea of ideas){
  const transport=isTransportCategory(idea.category);
  if(transport||idea.booked)fixedIdeas.add(idea.id);
  const keys=transport?['departure','arrival']:idea.booked&&idea.category==='stay'?['checkInDate','checkOutDate']:[];
  for(const key of keys){const value=String(idea.details[key]||'').slice(0,10);if(validDate(value))dates.add(value);}
 }
 return new Set([...items.filter(item=>fixedIdeas.has(item.idea_id)).map(item=>item.day_id),...days.filter(day=>day.date&&dates.has(day.date)).map(day=>day.id)]);
}

// Keep calendar slots (including gaps, duplicate dates and undated slots) intact.
// Fixed days retain their slots; flexible day contents move around those anchors.
export function cascadeDayDates(days:Day[],ids:string[],fixed:Set<string>):Day[]{
 const byId=new Map(days.map(day=>[day.id,day]));
 const flexible=ids.filter(id=>!fixed.has(id));let index=0;
 return days.map((slot,position)=>{
  const day=fixed.has(slot.id)?slot:byId.get(flexible[index++])!;
  return {...day,position:position+1,date:slot.date,title:day.date===slot.date?day.title:dayName(day)};
 });
}
export type DaySnapshot=Pick<Day,'id'|'title'|'date'>;
