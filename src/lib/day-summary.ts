import {isTransportCategory,type Category} from './types';

// Callers pass only ideas visible in this view; sharing is projected first.
export function daySummary(ideas:readonly {category:Category}[]){
 const counts:Partial<Record<Category,number>>={};
 let stops=0,travel=0;
 for(const {category} of ideas){
  counts[category]=(counts[category]||0)+1;
  if(isTransportCategory(category))travel++;else stops++;
 }
 return {counts,stops,travel};
}
export type DaySummary=ReturnType<typeof daySummary>;

// A visual preview only: never changes stop order or persists a day name.
export function featuredDayStop<T extends {category:Category}>(ideas:readonly T[],hasPhoto:(idea:T)=>boolean){
 const stops=ideas.filter(i=>!isTransportCategory(i.category));
 const featured=stops.find(i=>hasPhoto(i)&&['activity','hike','tour'].includes(i.category))
  ||stops.find(hasPhoto)||stops[0]||null;
 return {featured,moreStops:Math.max(0,stops.length-1)};
}
