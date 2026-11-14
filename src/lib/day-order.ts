import type {Day} from './types';

// Dates are never rewritten by arrangement. Undated days keep their place
// during a full sort; a newly dated/edited day is the only day we reposition.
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
